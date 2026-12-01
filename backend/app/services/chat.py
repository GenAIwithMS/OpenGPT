import logging
import os
import uuid
from typing import Optional, List, Dict, Any
from datetime import datetime, date
from langchain_core.messages import HumanMessage, AIMessage, ToolMessage, RemoveMessage
from app.services.chatbot import (
    chatbot,
    chatbot_memory,
    retrieve_all_threads,
    save_thread_title,
    get_thread_title_from_db,
    get_all_thread_metadata,
    touch_thread
)
from app.services.thread import generate_thread_id, generate_id_name
from app.services.rag import has_document
from app.services import chat_approvals, model_router, projects
from app.services.memory import HISTORY_TOOL, MEMORY_TOOLS, memory_changed
from app.services.citations import extract_sources, link_citations, renumber_sources
from app.error_handlers import log_error, public_error
from app.exceptions import NotFoundError
from app.llm import split_content

logger = logging.getLogger(__name__)

# How much of the earlier conversation a deep research run receives as context
DEEP_RESEARCH_HISTORY_MESSAGES = 6
DEEP_RESEARCH_HISTORY_CHARS = 4000


def _uses_files(thread_id: str, doc_exists: bool) -> bool:
    """Whether this reply gets document context: the chat's files or its project's
    (Auto picks a stronger model for those)."""
    if doc_exists:
        return True
    project = projects.project_for_thread(thread_id)
    return bool(project) and has_document(project["id"])


class ChatService:
    """Service class to handle chat-related business logic"""
    
    @staticmethod
    def create_new_thread(project_id: Optional[str] = None) -> str:
        """Create a new thread (in a project, if given) and return its ID"""
        if project_id:
            projects.get(project_id)  # raises NotFoundError
        thread_id = generate_thread_id()
        save_thread_title(thread_id, "New Chat")
        if project_id:
            projects.set_thread_project(thread_id, project_id)
        return thread_id
    
    @staticmethod
    def get_or_create_thread_title(thread_id: str, user_message: Optional[str] = None) -> str:
        db_title = get_thread_title_from_db(thread_id)
        
        # If title is "New Chat" (default), generate a new one from the message
        if db_title and db_title != "New Chat":
            return db_title
        
        # Generate new title from user message
        if user_message:
            try:
                title = generate_id_name(user_message)
                save_thread_title(thread_id, title)
                return title
            except Exception as e:
                logger.warning(f"Error generating title: {e}")
                return str(thread_id)[:8] + "..."
        
        return str(thread_id)[:8] + "..."
    
    @staticmethod
    def get_all_threads() -> List[Dict[str, str]]:
        thread_ids = retrieve_all_threads()
        metadata = get_all_thread_metadata()
        
        threads = []
        for tid in thread_ids:
            thread_meta = metadata.get(tid, {})
            title = thread_meta.get("title", "New Chat") if isinstance(thread_meta, dict) else thread_meta
            updated_at = thread_meta.get("updated_at") if isinstance(thread_meta, dict) else None
            threads.append({
                "thread_id": tid,
                "title": title,
                "updated_at": updated_at,
                "project_id": thread_meta.get("project_id") if isinstance(thread_meta, dict) else None,
                "pinned": bool(thread_meta.get("pinned")) if isinstance(thread_meta, dict) else False,
            })
        
        # Pinned chats first, then most recent first (the second sort is stable).
        threads.sort(key=lambda x: x.get("updated_at") or datetime.min, reverse=True)
        threads.sort(key=lambda x: not x["pinned"])
        
        return threads
    
    @staticmethod
    def load_conversation(thread_id: str) -> List[Dict[str, str]]:
        try:
            state = chatbot.get_state(config={"configurable": {"thread_id": thread_id}})
            messages = state.values.get("messages", [])
            
            formatted_messages = []
            memory_updated = False   # a memory tool changed something since the last answer
            for message in messages:
                extra = message.additional_kwargs or {}
                if isinstance(message, ToolMessage):
                    if message.name in MEMORY_TOOLS and memory_changed(message.content):
                        memory_updated = True
                    continue
                if isinstance(message, HumanMessage):
                    memory_updated = False
                    formatted_messages.append({
                        "content": message.content,
                        "type": "human",
                        "tools": extra.get("tools"),
                    })
                elif isinstance(message, AIMessage):
                    if message.content:
                        formatted_messages.append({
                            "content": message.content,
                            "type": "ai",
                            "tool_used": extra.get("tool_used"),
                            "research": extra.get("research_activity"),
                            "memory_updated": memory_updated,
                        })
                        memory_updated = False
            
            return formatted_messages
        except Exception as e:
            logger.warning(f"Error loading conversation: {e}")
            return []
    
    @staticmethod
    def send_message(message: str, thread_id: str, tools: Optional[List[str]] = None) -> Dict[str, Any]:
        config = {
            "configurable": {"thread_id": thread_id},
            "metadata": {"thread_id": thread_id}
        }
        
        try:
            # Blogs: run the blog writer and save the turn to the thread
            if tools and "blogs" in tools:
                blog = ChatService._run_blog(chatbot, config, message)
                touch_thread(thread_id)
                return {"response": blog, "thread_id": thread_id, "tool_used": "blogs"}

            # If deep_research tool is requested, use the deep research graph
            if tools and "deep_research" in tools:
                try:
                    from app.tools.deep_research.deep_researcher import deep_researcher as deep_research_app

                    deep_input = {
                        "messages": [HumanMessage(content=message)]
                    }

                    deep_config = {
                        "configurable": {"allow_clarification": False}
                    }

                    final_state = deep_research_app.invoke(deep_input, deep_config)

                    touch_thread(thread_id)

                    return {
                        "response": final_state.get("final_report", "Deep research completed successfully"),
                        "thread_id": thread_id,
                        "tool_used": "deep_research"
                    }
                except Exception as deep_error:
                    error_msg = str(deep_error)
                    logger.warning(f"Error using deep research tool: {error_msg}")
                    return {
                        "response": f"⚠️ **Deep Research Failed**\n\n{public_error(log_error('Deep research failed', deep_error), deep_error)}",
                        "thread_id": thread_id,
                        "tool_used": "deep_research"
                    }

            # Check if thread has a document
            doc_exists = has_document(thread_id)
            
            # Invoke chatbot with user message
            final_state = chatbot.invoke(
                {
                    "messages": [HumanMessage(content=message)],
                    "has_document": doc_exists,
                    "thread_id": thread_id
                },
                config=config
            )
            
            messages = final_state["messages"]
            
            # Update thread timestamp to show recent activity
            touch_thread(thread_id)
            
            # Extract the last AI message
            ai_response = None
            has_tool_calls = False
            
            for msg in reversed(messages):
                if isinstance(msg, ToolMessage):
                    has_tool_calls = True
                if isinstance(msg, AIMessage) and not ai_response:
                    ai_response = msg.content
                    break
            
            return {
                "response": ai_response or "No response generated",
                "thread_id": thread_id,
                "has_tool_calls": has_tool_calls
            }
        except Exception as e:
            logger.warning(f"Error sending message: {e}")
            raise Exception(f"Failed to send message: {str(e)}")

    @staticmethod
    def regenerate_message(thread_id: str, tools: Optional[List[str]] = None, model: Optional[str] = None) -> Dict[str, Any]:
        """Regenerate the last AI response without appending a new human message.

        This re-runs the agent from the current thread state so the prior user
        prompt is reused as context instead of being sent again.
        """
        config = {
            "configurable": {"thread_id": thread_id},
            "metadata": {"thread_id": thread_id},
        }

        try:
            # Blogs: rewrite the blog for the thread's last prompt
            if tools and "blogs" in tools:
                current = chatbot.get_state(config)
                messages = list(current.values["messages"]) if current and current.values else []
                last_human = next(
                    (i for i in range(len(messages) - 1, -1, -1) if isinstance(messages[i], HumanMessage)),
                    None,
                )
                if last_human is None:
                    raise Exception("No blog topic found to regenerate")
                removals = [RemoveMessage(id=m.id) for m in messages[last_human + 1:] if getattr(m, "id", None)]
                if removals:
                    chatbot.update_state(current.config, {"messages": removals})
                blog = ChatService._run_blog(
                    chatbot, config, messages[last_human].content, human_in_state=True
                )
                touch_thread(thread_id)
                return {"response": blog, "thread_id": thread_id, "tool_used": "blogs"}

            # Chatbot path: drop the whole last answer, including its tool calls
            # and results, so tools (e.g. Search) run again for the new answer.
            current = chatbot.get_state(config)
            messages = list(current.values["messages"]) if current and current.values else []

            last_human = next(
                (i for i in range(len(messages) - 1, -1, -1) if isinstance(messages[i], HumanMessage)),
                None,
            )
            if last_human is None or last_human == len(messages) - 1:
                raise Exception("No AI response found to regenerate")

            removals = [RemoveMessage(id=m.id) for m in messages[last_human + 1:] if getattr(m, "id", None)]
            chatbot.update_state(current.config, {"messages": removals})

            doc_exists = has_document(thread_id)
            question = messages[last_human].content if isinstance(messages[last_human].content, str) else ""
            name, _ = model_router.choose(question, model, has_document=_uses_files(thread_id, doc_exists))
            final_state = chatbot.invoke(
                {
                    "messages": [],
                    "has_document": doc_exists,
                    "thread_id": thread_id,
                },
                config={**config, "configurable": {**config["configurable"], "model_name": name}},
            )
            touch_thread(thread_id)

            # The new turn: everything after the prompt
            out = list(final_state["messages"])
            prompt_at = max(i for i, m in enumerate(out) if isinstance(m, HumanMessage))
            turn = out[prompt_at + 1:]
            tool_outputs = [m.content for m in turn if isinstance(m, ToolMessage) and isinstance(m.content, str)]
            final_ai = next((m for m in reversed(turn) if isinstance(m, AIMessage)), None)
            answer = split_content(final_ai)[0] if final_ai else ""

            # Turn citation markers into links, as the streaming path does, and
            # save that version.
            sources = {}
            for output in renumber_sources(tool_outputs):
                sources.update(extract_sources(output))
            linked = link_citations(answer, sources)
            if final_ai is not None and linked != answer:
                chatbot.update_state(
                    config, {"messages": [AIMessage(id=final_ai.id, content=linked)]}, as_node="chat_node"
                )

            return {
                "response": linked or "No response generated",
                "thread_id": thread_id,
                "has_tool_calls": bool(tool_outputs),
            }
        except Exception as e:
            logger.warning(f"Error regenerating message: {e}")
            raise Exception(f"Failed to regenerate message: {str(e)}")

    @staticmethod
    def _stream_chatbot(graph, config, doc_exists: bool, human_message, temporary: bool = False, tools=None,
                        model: Optional[str] = None, route_text: Optional[str] = None):
        """Yield live-thinking/ai chunks while running the chatbot graph.

        When ``human_message`` is provided it is sent as a new turn; when it is
        ``None`` the graph continues from the current checkpoint (used for
        edit/regenerate so no duplicate user message is appended).

        ``graph`` is the compiled chatbot (``chatbot`` for persisted chats or
        ``chatbot_memory`` for temporary, session-only chats). When ``temporary``
        is True nothing is persisted back to the database.
        """
        yield {"content": "Thinking...", "message_type": "thinking"}

        seen_tool_calls = set()
        input_messages = (
            [HumanMessage(content=human_message, additional_kwargs={"tools": list(tools)} if tools else {})]
            if human_message is not None else []
        )

        # Streamed text holds the final answer and, for reasoning models, the
        # chain-of-thought (see app.llm.split_content). Keep the answer in the response bubble and the
        # reasoning in the thinking bar so the saved response stays clean.
        answer_parts = []
        reasoning_parts = []
        # Search results the model saw, in order. Once the answer is complete
        # they are numbered across the whole turn (like the model saw them)
        # to resolve its ``【n†source】`` citation markers.
        tool_outputs = []

        # The model for this reply: the one picked in the menu, or Auto's choice
        # (see model_router). The UI shows which one answered.
        name, auto = model_router.choose(
            human_message if human_message is not None else (route_text or ""), model,
            has_document=_uses_files(config["configurable"]["thread_id"], doc_exists))
        yield {"message_type": "model", "model": name, "auto": auto}

        # can_ask: connector tools may pause and ask the user (see chat_approvals);
        # their questions arrive as "custom" stream events.
        run_config = {**config, "configurable": {**config["configurable"], "can_ask": True, "model_name": name}}
        stream = graph.stream(
            {
                "messages": input_messages,
                "has_document": doc_exists,
                "thread_id": config["configurable"]["thread_id"],
                "tools": list(tools or []),
            },
            config=run_config,
            stream_mode=["messages", "custom"],
        )
        try:
            yield from ChatService._relay_chat_stream(
                stream, seen_tool_calls, answer_parts, reasoning_parts, tool_outputs
            )
        except GeneratorExit:
            # The client stopped the response (Stop button or closed tab).
            # End the graph run now and keep what was already streamed, so the
            # answer isn't lost. A tool call left unanswered by the stop is
            # repaired by close_dangling_tool_calls on the next message.
            # A tool waiting for the user's approval gets "no" first.
            chat_approvals.cancel_thread(config["configurable"]["thread_id"])
            stream.close()
            if not temporary:
                partial = "".join(answer_parts).strip()
                if partial:
                    ChatService._save_stopped_answer(config, partial)
            raise

        # Persist the full assistant response. langgraph's streamed-chunk merge
        # leaves the stored AIMessage empty for this model, so write it back
        # explicitly: drop the trailing (empty) assistant message and append one
        # with the real content. The answer lives in ``content``; only fall back
        # to reasoning when the model emitted no final answer. Temporary chats
        # are never persisted — they live only in the in-memory graph.
        # Citation markers are rewritten as links in one pass at the end; the
        # client swaps its streamed text for this final version.
        sources = {}
        for output in renumber_sources(tool_outputs):
            sources.update(extract_sources(output))
        answer = "".join(answer_parts)
        linked = link_citations(answer, sources)
        if linked != answer:
            yield {"content": linked, "message_type": "ai_replace"}

        if temporary:
            return
        persist_text = linked.strip() or "".join(reasoning_parts).strip()
        if persist_text:
            try:
                current = chatbot.get_state(config=config)
                msgs = list(current.values.get("messages", []))
                ops = []
                if msgs and isinstance(msgs[-1], AIMessage):
                    ops.append(RemoveMessage(id=msgs[-1].id))
                ops.append(AIMessage(content=persist_text))
                # One update (one checkpoint) instead of a remove plus an add.
                chatbot.update_state(config, {"messages": ops})
            except Exception as e:
                logger.warning(f"Error persisting final assistant message: {e}")
        # Move the thread to the top of the sidebar.
        touch_thread(config["configurable"]["thread_id"])

    @staticmethod
    def _save_stopped_answer(config, partial: str) -> None:
        """Save the part of an answer that streamed before the user pressed Stop."""
        try:
            chatbot.update_state(config, {"messages": [AIMessage(content=partial)]})
        except Exception as e:
            logger.warning(f"Error saving stopped answer: {e}")

    @staticmethod
    def _relay_chat_stream(stream, seen_tool_calls, answer_parts, reasoning_parts, tool_outputs):
        """Turn graph message chunks into client events, collecting the answer."""
        for mode, payload in stream:
            if mode == "custom":
                # A connector tool asks the user before acting, then reports the answer.
                if isinstance(payload, dict) and payload.get("type") == "approval":
                    yield {"message_type": "approval", "approval": payload["approval"]}
                elif isinstance(payload, dict) and payload.get("type") == "approval_done":
                    yield {"message_type": "approval_done", "id": payload["id"], "decision": payload["decision"]}
                continue
            message_chunk, metadata = payload
            # Tool produced a result -> live "finished" signal
            if isinstance(message_chunk, ToolMessage):
                name = getattr(message_chunk, "name", None) or "tool"
                if isinstance(message_chunk.content, str):
                    tool_outputs.append(message_chunk.content)
                    if name in MEMORY_TOOLS and memory_changed(message_chunk.content):
                        yield {"message_type": "memory"}
                yield {
                    "content": f"Finished using {name}.",
                    "message_type": "thinking",
                }
                continue

            if isinstance(message_chunk, AIMessage):
                # The assistant is invoking a tool -> live "using" signal
                for tc in getattr(message_chunk, "tool_calls", None) or []:
                    tc_id = tc.get("id")
                    name = tc.get("name", "tool")
                    if tc_id and tc_id not in seen_tool_calls:
                        seen_tool_calls.add(tc_id)
                        if name == "Knowledge":
                            label = "Searching your knowledge base..."
                        elif name == "Skill":
                            label = "Using a skill..."
                        elif name in MEMORY_TOOLS:
                            label = "Updating memory..."
                        elif name == HISTORY_TOOL:
                            label = "Searching your past chats..."
                        elif "__" in name:  # connector tool: server__tool
                            server, tool = name.split("__", 1)
                            label = f"Using {tool} ({server})..."
                        else:
                            label = f"Using {name}..."
                        yield {
                            "content": label,
                            "message_type": "thinking",
                        }

                # Answer text vs. reasoning; providers format these differently.
                content, reasoning = split_content(message_chunk)
                # The actual answer -> response bubble.
                if content:
                    answer_parts.append(content)
                    yield {"content": content, "message_type": "ai"}
                # The model's chain-of-thought arrives in ``reasoning_content``
                # -> thinking bar (kept out of the saved response).
                if reasoning:
                    reasoning_parts.append(reasoning)
                    yield {"content": reasoning, "message_type": "thinking"}

    @staticmethod
    def _stream_blog(graph, config, topic: str, temporary: bool = False, human_in_state: bool = False):
        """Run the blog writer as a turn of the conversation.

        Yields ``progress`` chunks for each step and the finished blog as an
        ``ai`` chunk, then saves the turn (prompt and blog) to the thread like
        deep research does, so blogs survive a reload and message positions
        stay in step with the UI. A failed run saves its error message too.
        ``human_in_state`` means the prompt is already in the thread (edit,
        regenerate), so only the answer is added.
        """
        from app.tools.blogs.graph import app as blog_app

        blog = ""
        try:
            blog_state = {
                "topic": topic,
                "as_of": date.today().isoformat(),
                "persist": not temporary,
            }
            for event in blog_app.stream(blog_state, stream_mode="updates"):
                for node_name, node_output in event.items():
                    if node_name == "router":
                        yield {
                            "content": f"✓ Routing complete - Mode: {node_output.get('mode', 'unknown')}",
                            "message_type": "progress",
                            "node": "router",
                        }
                    elif node_name == "research":
                        evidence_count = len(node_output.get("evidence", []))
                        yield {
                            "content": f"✓ Research complete - Found {evidence_count} sources",
                            "message_type": "progress",
                            "node": "research",
                        }
                    elif node_name == "orchestrator":
                        plan = node_output.get("plan")
                        if plan:
                            yield {
                                "content": f"✓ Planning complete - {len(plan.tasks)} sections planned",
                                "message_type": "progress",
                                "node": "orchestrator",
                            }
                    elif node_name == "worker":
                        yield {"content": "✓ Section written", "message_type": "progress", "node": "worker"}
                    elif node_name == "reducer" and "final" in node_output:
                        blog = node_output["final"]
                        yield {"content": blog, "message_type": "ai", "node": "final"}
        except Exception as blog_error:
            error_msg = str(blog_error)
            if "name resolution failed" in error_msg or "503" in error_msg:
                logger.warning(f"Blog service unavailable: {error_msg}")
                blog = (
                    "⚠️ **Blog Generation Failed**\n\nThe blog generation service is currently "
                    "unavailable (network connection issue). This could be due to:\n"
                    "- External API service is down\n- Network connectivity issues\n"
                    "- DNS resolution problems\n\nPlease try again later or use the regular "
                    "chat without the blog tool."
                )
            else:
                blog = (
                    "⚠️ **Blog Generation Failed**\n\nAn error occurred while generating the blog "
                    f"(ref {log_error('Blog tool failed', blog_error)}).\n\n"
                    "Please try again or use the regular chat without the blog tool."
                )
            yield {"content": blog, "message_type": "ai"}

        if blog:
            try:
                turn = []
                if not human_in_state:
                    turn.append(HumanMessage(content=topic, additional_kwargs={"tools": ["blogs"]}))
                turn.append(AIMessage(content=blog, additional_kwargs={"tool_used": "blogs"}))
                graph.update_state(config, {"messages": turn}, as_node="chat_node")
            except Exception as e:
                logger.warning(f"Error saving blog turn: {e}")

    @staticmethod
    def _run_blog(graph, config, topic: str, human_in_state: bool = False) -> str:
        """Non-streaming blog run: returns the finished blog (or error text)."""
        blog = ""
        for chunk in ChatService._stream_blog(graph, config, topic, human_in_state=human_in_state):
            if chunk["message_type"] == "ai":
                blog = chunk["content"]
        return blog or "Blog generation produced no output."

    @staticmethod
    def _stream_deep_research(graph, config, message: str, human_in_state: bool = False):
        """Run the deep research graph as a turn of the conversation.

        Yields a ``research`` chunk for every step the agent takes (planning,
        thinking, searches, sources, findings) and ``ai`` chunks with the
        report as it is written. Earlier turns of the thread are passed in as
        context, and the finished turn (prompt, report and its activity log) is
        saved to the thread so it stays part of the conversation.

        ``human_in_state`` is True when the prompt is already the thread's last
        message (edit flow), so it is not appended a second time.
        """
        from app.tools.deep_research.deep_researcher import deep_researcher as deep_research_app

        # Recent conversation, so the research can build on what was said before
        try:
            state = graph.get_state(config)
            thread_messages = list(state.values.get("messages", [])) if state and state.values else []
        except Exception:
            thread_messages = []
        if human_in_state and thread_messages and isinstance(thread_messages[-1], HumanMessage):
            thread_messages = thread_messages[:-1]
        history = [
            type(m)(content=m.content[:DEEP_RESEARCH_HISTORY_CHARS])
            for m in thread_messages
            if isinstance(m, (HumanMessage, AIMessage)) and isinstance(m.content, str) and m.content
        ][-DEEP_RESEARCH_HISTORY_MESSAGES:]

        deep_input = {"messages": history + [HumanMessage(content=message)]}
        deep_config = {
            "configurable": {
                "allow_clarification": False,
                "max_researcher_iterations": int(os.getenv("DEEP_RESEARCH_MAX_ITERATIONS", "3")),
                "max_react_tool_calls": int(os.getenv("DEEP_RESEARCH_MAX_TOOL_CALLS", "6")),
                # Links all web searches of this run (Parallel session)
                "search_session_id": f"research-{uuid.uuid4()}",
            }
        }

        activity = []
        report_parts = []
        final_report = ""
        failed = False

        try:
            for namespace, mode, payload in deep_research_app.stream(
                deep_input, deep_config, stream_mode=["updates", "custom", "messages"], subgraphs=True
            ):
                if mode == "custom":
                    event = {"id": len(activity), **payload}
                    activity.append(event)
                    yield {"message_type": "research", "event": event}
                elif mode == "messages":
                    chunk, metadata = payload
                    if (
                        metadata.get("langgraph_node") == "final_report_generation"
                        and isinstance(chunk.content, str)
                        and chunk.content
                    ):
                        report_parts.append(chunk.content)
                        yield {"content": chunk.content, "message_type": "ai", "node": "report"}
                elif mode == "updates" and not namespace and "final_report_generation" in payload:
                    final_report = payload["final_report_generation"].get("final_report", "")
        except Exception as deep_error:
            failed = True
            error_msg = str(deep_error)
            logger.warning(f"Error streaming deep research: {error_msg}")
            message = public_error(log_error("Deep research stream failed", deep_error), deep_error)
            event = {"id": len(activity), "kind": "error", "text": message}
            activity.append(event)
            yield {"message_type": "research", "event": event}
            final_report = f"⚠️ **Deep Research Failed**\n\n{message}"
            report_parts = []

        report = "".join(report_parts) or final_report
        if not report_parts and report:
            # Nothing was streamed token-by-token (or the run failed): send it whole
            yield {"content": report, "message_type": "ai", "node": "report"}

        if not failed:
            event = {"id": len(activity), "kind": "done"}
            activity.append(event)
            yield {"message_type": "research", "event": event}

        # Save the turn to the thread so it is part of the conversation
        if report:
            try:
                turn = []
                if not human_in_state:
                    turn.append(HumanMessage(content=message, additional_kwargs={"tools": ["deep_research"]}))
                turn.append(AIMessage(
                    content=report,
                    additional_kwargs={"tool_used": "deep_research", "research_activity": activity},
                ))
                graph.update_state(config, {"messages": turn}, as_node="chat_node")
            except Exception as e:
                logger.warning(f"Error saving deep research turn: {e}")

    @staticmethod
    def stream_message(message: str, thread_id: str, tools: Optional[List[str]] = None, temporary: bool = False,
                       model: Optional[str] = None):
        # Temporary chats run on an in-memory checkpointer and never touch the
        # database. Use the memory-backed graph so nothing is persisted.
        graph = chatbot_memory if temporary else chatbot

        config = {
            "configurable": {"thread_id": thread_id},
            "metadata": {"thread_id": thread_id}
        }

        try:
            # Blogs: stream the blog writer and save the turn to the thread
            if tools and "blogs" in tools:
                yield from ChatService._stream_blog(graph, config, message, temporary=temporary)
                if not temporary:
                    touch_thread(thread_id)
                return

            # If deep_research tool is requested, run the deep research graph
            if tools and "deep_research" in tools:
                yield from ChatService._stream_deep_research(graph, config, message)
                if not temporary:
                    touch_thread(thread_id)
                return

            # Check if thread has a document (skipped for temp chats — they
            # cannot have uploaded PDFs and must not touch document storage).
            doc_exists = False if temporary else has_document(thread_id)

            # Stream tokens from the chatbot graph (live thinking + AI output)
            yield from ChatService._stream_chatbot(graph, config, doc_exists, message, temporary, tools, model=model)
        except Exception as e:
            logger.warning(f"Error streaming message: {e}")
            raise Exception(f"Failed to stream message: {str(e)}")
    
    @staticmethod
    def edit_message_stream(thread_id: str, new_content: str, human_index: int, tools: Optional[List[str]] = None,
                            model: Optional[str] = None):
        """Edit a previously sent user message and regenerate the response.

        The targeted human turn is rewritten in-place, every message after it
        is dropped (mirroring how ChatGPT/Claude discard the conversation after
        an edited message), and the agent re-runs from that point.
        """
        config = {
            "configurable": {"thread_id": thread_id},
            "metadata": {"thread_id": thread_id},
        }

        try:
            doc_exists = has_document(thread_id)

            current = chatbot.get_state(config)
            messages = list(current.values["messages"]) if current and current.values else []

            human_indices = [i for i, m in enumerate(messages) if isinstance(m, HumanMessage)]
            if not human_indices or human_index < 0 or human_index >= len(human_indices):
                raise Exception("Invalid message index to edit")

            target_idx = human_indices[human_index]

            # Both the removals and the re-inserted (edited) human message must be
            # applied in a SINGLE update_state. Using two separate calls with the
            # same checkpoint config causes the second to overwrite the first,
            # dropping the removals and merely appending a duplicate human turn.
            edit_ops = [
                RemoveMessage(id=m.id)
                for m in messages[target_idx:]
                if getattr(m, "id", None)
            ]
            edit_ops.append(
                HumanMessage(content=new_content, additional_kwargs={"tools": tools} if tools else {})
            )
            chatbot.update_state(current.config, {"messages": edit_ops})

            # Blogs: rewrite the blog for the edited prompt and save it
            if tools and "blogs" in tools:
                yield from ChatService._stream_blog(chatbot, config, new_content, human_in_state=True)
                touch_thread(thread_id)
                return

            # If deep_research tool is requested, run the deep research graph
            if tools and "deep_research" in tools:
                yield from ChatService._stream_deep_research(
                    chatbot, config, new_content, human_in_state=True
                )
                touch_thread(thread_id)
                return

            yield from ChatService._stream_chatbot(chatbot, config, doc_exists, None, tools=tools, model=model,
                                                   route_text=new_content)
            touch_thread(thread_id)
        except Exception as e:
            logger.warning(f"Error editing message: {e}")
            raise Exception(f"Failed to edit message: {str(e)}")

    @staticmethod
    def update_research_report(thread_id: str, report_index: int, content: str) -> bool:
        """Replace the text of a saved deep research report.

        ``report_index`` is the report's position among the thread's deep
        research answers. The activity log saved with it is kept.
        """
        config = {"configurable": {"thread_id": thread_id}}
        state = chatbot.get_state(config)
        messages = state.values.get("messages", []) if state and state.values else []
        reports = [
            m for m in messages
            if isinstance(m, AIMessage) and m.additional_kwargs.get("tool_used") == "deep_research"
        ]
        if report_index < 0 or report_index >= len(reports):
            return False

        target = reports[report_index]
        # A message with an existing id replaces the stored one
        chatbot.update_state(
            config,
            {"messages": [AIMessage(id=target.id, content=content, additional_kwargs=target.additional_kwargs)]},
            as_node="chat_node",
        )
        touch_thread(thread_id)
        return True

    @staticmethod
    def replace_message_content(thread_id: str, message_index: int, content: str) -> bool:
        """Replace the text of one saved reply.

        ``message_index`` is the message's position in the conversation as the
        UI lists it (the same filter ``load_conversation`` uses: tool messages
        are hidden and empty replies are skipped). Used when the selection bar
        rewrites a passage and the user keeps it. Additional metadata (tool
        used, research log) is preserved.
        """
        config = {"configurable": {"thread_id": thread_id}}
        state = chatbot.get_state(config)
        messages = state.values.get("messages", []) if state and state.values else []
        displayed = [
            m for m in messages
            if isinstance(m, HumanMessage) or (isinstance(m, AIMessage) and m.content)
        ]
        if message_index < 0 or message_index >= len(displayed):
            return False
        target = displayed[message_index]
        if not isinstance(target, AIMessage):
            return False
        # A message with an existing id replaces the stored one.
        chatbot.update_state(
            config,
            {"messages": [AIMessage(id=target.id, content=content, additional_kwargs=target.additional_kwargs)]},
            as_node="chat_node",
        )
        touch_thread(thread_id)
        return True

    @staticmethod
    def update_thread_title(thread_id: str, title: str) -> bool:
        """Update the title for a thread"""
        try:
            save_thread_title(thread_id, title)
            return True
        except Exception as e:
            logger.warning(f"Error updating title: {e}")
            return False
    
    @staticmethod
    def set_thread_pinned(thread_id: str, pinned: bool) -> None:
        """Pin a chat to the top of the list, or unpin it. Doesn't count as
        using the chat (updated_at stays)."""
        from app.database import DatabaseConfig, ThreadMetadata
        with DatabaseConfig.get_session_factory()() as db:
            changed = (db.query(ThreadMetadata).filter_by(thread_id=thread_id)
                       .update({ThreadMetadata.pinned: bool(pinned), ThreadMetadata.updated_at: ThreadMetadata.updated_at},
                               synchronize_session=False))
            if not changed:
                raise NotFoundError("Thread not found")
            db.commit()

    @staticmethod
    def delete_thread(thread_id: str) -> bool:
        """Delete a thread and all its associated data"""
        from app.database import DatabaseConfig, ThreadMetadata
        from app.services.chatbot import check_pointer
        from app.services.rag import delete_documents
        
        session = DatabaseConfig.get_session_factory()()
        try:
            # Delete from database tables (cascade will handle related records)
            
            # Delete checkpoints and checkpoint writes
            check_pointer.delete_thread(thread_id)
            
            # Delete thread metadata
            session.query(ThreadMetadata).filter_by(thread_id=thread_id).delete()
            
            session.commit()
            
            # Remove every uploaded document, its metadata file and cached index.
            try:
                delete_documents(thread_id)
            except Exception as e:
                # Don't fail the whole operation if file cleanup fails
                logger.warning(f"Failed to delete storage files for thread {thread_id}: {e}")

            # Saved memories stay (they are about the user); the search cache forgets the chat.
            from app.services import memory
            memory.forget_chat(thread_id)

            logger.info(f"Successfully deleted thread: {thread_id}")
            return True
            
        except Exception as e:
            session.rollback()
            logger.warning(f"Error deleting thread {thread_id}: {e}")
            return False
        finally:
            session.close()

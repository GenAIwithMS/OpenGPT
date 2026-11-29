import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import ConnectorLogo from './settings/ConnectorLogo';
import ApprovalCard from './ApprovalCard';
import { chatService } from '../services/api';

const DECISION_TEXT = { allow: 'Allowed', deny: 'Denied' };

// A connector tool that may change something asks first. Read-only tools never
// show this. No answer within 5 minutes, or Stop, counts as Deny.
const ChatApprovalCard = ({ approval }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const decided = approval.decision;

  const answer = async (decision) => {
    setBusy(true);
    setError(null);
    try {
      await chatService.answerApproval(approval.id, decision);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const argumentsBlock = approval.arguments && approval.arguments !== '{}' ? (
    <pre className="thin-scroll mb-3 max-h-40 overflow-auto rounded-lg bg-black/30 p-2.5 font-mono text-[11px] leading-relaxed text-gray-200">
      {approval.arguments}
    </pre>
  ) : null;

  if (decided) {
    return (
      <div
        role="group"
        aria-label={`Approval: ${approval.tool} on ${approval.connector}`}
        className="not-prose my-3 rounded-xl border border-gray-700/80 bg-[#1f2026] text-sm"
      >
        <div className="flex items-center gap-2.5 px-3 py-3">
          <ConnectorLogo id={approval.connector_id} name={approval.connector} size="h-7 w-7" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-gray-100">{approval.tool}</p>
            <p className="text-xs text-gray-400">{approval.connector}</p>
          </div>
          <span className={`flex items-center gap-1 text-xs ${decided === 'deny' ? 'text-red-300' : 'text-green-300'}`}>
            {decided === 'deny' ? <X size={13} /> : <Check size={13} />}
            {DECISION_TEXT[decided] || decided}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div role="group" aria-label={`Approval: ${approval.tool} on ${approval.connector}`} className="not-prose my-3">
      <div className="mb-1.5 flex items-center gap-2 text-xs text-gray-400">
        <ConnectorLogo id={approval.connector_id} name={approval.connector} size="h-5 w-5" />
        <span>{approval.connector}</span>
      </div>
      <ApprovalCard
        header={approval.destructive ? 'This can change or delete data' : 'This can change data'}
        questions={[{ q: `Allow ${approval.tool}?`, type: 'radio', options: ['Allow', 'Deny'], allowCustom: false }]}
        detail={argumentsBlock}
        autoAdvance={false}
        busy={busy}
        error={error}
        resettable={false}
        onSkip={() => answer('deny')}
        onSubmit={(answers) => answer(answers[0].selected[0] === 0 ? 'allow' : 'deny')}
      />
    </div>
  );
};

export default ChatApprovalCard;

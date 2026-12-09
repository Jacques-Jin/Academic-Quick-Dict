import { useState } from 'react';
import type { FeedbackApi } from '../../modules/feedback/feedbackApi';
import type { FeedbackQueue } from '../../modules/feedback/queue';
import type { Entry } from '../../types';
import { FeedbackForm } from './FeedbackForm';

export interface EntryFeedbackButtonProps {
  entry: Entry;
  api?: FeedbackApi;
  offline?: boolean;
  queue?: FeedbackQueue;
}

/** 词条内的反馈入口：点开后在原地展开表单（PRD F9） */
export function EntryFeedbackButton({ entry, api, offline, queue }: EntryFeedbackButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="ghost-button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        反馈
      </button>
      {open ? (
        <FeedbackForm
          entry={entry}
          api={api}
          offline={offline}
          queue={queue}
          onCancel={() => setOpen(false)}
          onSubmitted={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { GlowLine } from '../shell/GlowLine';
import { toast } from '../shell/Toast';
import { useGlowWait } from '../../hooks/useGlowWait';
import type { Entry, Tag } from '../../types';
import type { FeedbackApi } from '../../modules/feedback/feedbackApi';
import type { FeedbackQueue } from '../../modules/feedback/queue';
import { useWordbook } from '../../modules/userdata/useUserData';
import { StarButton } from './StarButton';
import { TagEditor } from '../wordbook/TagEditor';
import { EntryFeedbackButton } from '../feedback/EntryFeedbackButton';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '生词本读写失败';
}

export interface EntryActionsProps {
  entry: Entry;
  feedbackApi?: FeedbackApi;
  /** 离线时反馈写本机队列 */
  offline?: boolean;
  queue?: FeedbackQueue;
}

/** 词条内的收藏、tag 编辑与反馈入口（抽屉与整页详情共用） */
export function EntryActions({ entry, feedbackApi, offline, queue }: EntryActionsProps) {
  const { isStarred, itemOf, star, unstar, tags, createTag, tagEntry, untagEntry } = useWordbook();
  const [busy, setBusy] = useState(false);
  const { active: glowing, run: runGlow } = useGlowWait();

  const starred = isStarred(entry.id);
  const item = itemOf(entry.id);

  const toggleStar = async () => {
    setBusy(true);
    try {
      if (starred) {
        await runGlow(unstar(entry.id));
        toast.show(`已从生词本移除「${entry.term}」`);
      } else {
        await runGlow(star(entry));
        toast.show(`已加入生词本「${entry.term}」`);
      }
    } catch (error) {
      toast.show(messageOf(error), { tone: 'error', retry: () => void toggleStar() });
    } finally {
      setBusy(false);
    }
  };

  const toggleTag = async (tag: Tag) => {
    const assigned = item?.tags.some((own) => own.id === tag.id) ?? false;
    try {
      if (assigned) {
        await runGlow(untagEntry(entry.id, tag.id));
      } else {
        await runGlow(tagEntry(entry.id, tag.id));
      }
    } catch (error) {
      toast.show(messageOf(error), { tone: 'error' });
    }
  };

  const onCreate = async (name: string) => {
    try {
      await runGlow(createTag(name));
    } catch (error) {
      toast.show(messageOf(error), { tone: 'error' });
    }
  };

  return (
    <div className="entry-actions">
      {glowing ? <GlowLine variant="sweep" /> : null}
      <StarButton starred={starred} busy={busy} onToggle={() => void toggleStar()} />
      <Link
        className="ghost-button"
        to={`/origin?entry=${encodeURIComponent(entry.id)}&term=${encodeURIComponent(entry.term)}`}
      >
        查出处
      </Link>
      <EntryFeedbackButton entry={entry} api={feedbackApi} offline={offline} queue={queue} />
      {starred ? (
        <TagEditor
          tags={tags}
          assigned={item?.tags ?? []}
          onToggle={(tag) => void toggleTag(tag)}
          onCreate={onCreate}
        />
      ) : null}
    </div>
  );
}

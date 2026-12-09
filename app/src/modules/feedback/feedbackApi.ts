import { api } from '../../lib/api';
import type { FeedbackAppended, FeedbackInput, FeedbackState } from '../../types';

/** 反馈的接口面；页面与表单只认这个，测试里换成假实现 */
export interface FeedbackApi {
  state(): Promise<FeedbackState>;
  submit(input: FeedbackInput): Promise<FeedbackAppended>;
  export(): Promise<FeedbackState>;
}

export const httpFeedbackApi: FeedbackApi = {
  state: () => api.feedbackState(),
  submit: (input) => api.feedbackSubmit(input),
  export: () => api.feedbackExport(),
};

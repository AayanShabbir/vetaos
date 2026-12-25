import { memo } from 'react';
import { WorkshopLiveMount as LiveMount } from './WorkshopLiveMount';

export { WorkshopCapture } from './WorkshopCapture';
export { G10WorkshopExample } from './G10WorkshopExample';
export type { G10WorkshopExampleProps } from './G10WorkshopExample';
export { PushToTalk } from './PushToTalk';
export { WorkshopProject } from './WorkshopProject';
export { WorkshopLifeMount } from './WorkshopLifeMount';

/** Life renders each second for its clock. The capture code has nothing to do with it and stays as it is. */
export const WorkshopLiveMount = memo(LiveMount);
export type {
  PushToTalkDraft,
  PushToTalkProps,
  PushToTalkState,
  SavedFrame,
  WorkshopCaptureProps,
  WorkshopCaptureState,
  WorkshopProjectProps,
} from './types';

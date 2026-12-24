import { HarnessSprite, type SpriteState } from '../../../../components/HarnessSprite';

/** A harness mark: 16px beside its name, 20px in details. */
export function Mark({ id, state = 'idle', size = 16 }: { id: string; state?: SpriteState; size?: 16 | 20 }) {
  return (
    <span aria-hidden="true" style={{ display: 'inline-block', flex: 'none', width: size, height: size }}>
      <HarnessSprite harnessId={id} state={state} size={size} />
    </span>
  );
}

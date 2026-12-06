export type PlayingIndicatorState = 'playing' | 'paused' | null | undefined;

export default function PlayingOverlay({ state, large = false }: { state: PlayingIndicatorState; large?: boolean }) {
  if (!state) return null;
  return (
    <div className={`playing-overlay ${state === 'playing' ? 'is-playing' : 'is-paused'} ${large ? 'is-large' : ''}`} aria-hidden="true">
      <span className="eq-bar eq-bar-1" />
      <span className="eq-bar eq-bar-2" />
      <span className="eq-bar eq-bar-3" />
      <span className="eq-bar eq-bar-4" />
    </div>
  );
}

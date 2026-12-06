// Shared spatial clock for all body parts in one clip. Local video time is
// measured in seconds, independently of which parts were visible in a frame.
export function heightAtVideoTime(time, duration) {
  const fraction = Math.max(0, Math.min(1, time / duration));
  return -3.55 + 7.1 * fraction;
}

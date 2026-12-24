export const gestures = { twirl: 96, wave: 84, hop: 72, peace: 84 };
export const lengths = { ...gestures, playful: 192, walk: 96, turn: 120, bend: 96, sit: 144 };
export const clipSeconds = (name) =>
  (lengths[name] * (name === "playful" ? 0.55 : name === "walk" ? 0.68 : 1)) / 24;

export function validFrame(clip, frame) {
  return (
    typeof clip === "string" &&
    Object.hasOwn(lengths, clip) &&
    (frame === null || (Number.isInteger(frame) && frame >= 0 && frame < lengths[clip]))
  );
}

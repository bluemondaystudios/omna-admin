// Home exercise programmes: the library's body areas, how a dose is written, and a starter list.
import type { BodyArea, Exercise, ProgrammeItem } from './types';

export const BODY_AREAS: { value: BodyArea; label: string }[] = [
  { value: 'neck', label: 'Neck' },
  { value: 'shoulder', label: 'Shoulder' },
  { value: 'elbow_wrist_hand', label: 'Elbow, wrist & hand' },
  { value: 'back', label: 'Back' },
  { value: 'core', label: 'Core' },
  { value: 'hip', label: 'Hip' },
  { value: 'knee', label: 'Knee' },
  { value: 'ankle_foot', label: 'Ankle & foot' },
  { value: 'balance', label: 'Balance' },
  { value: 'general', label: 'General' },
];

export const bodyAreaLabel = (v: BodyArea): string => BODY_AREAS.find((a) => a.value === v)?.label ?? v;

export const FREQUENCIES = ['Once a day', 'Twice a day', '3 times a day', 'Every second day', '3 times a week'];

/** "3 sets × 12 reps · hold 5 s · Twice a day" (only the parts that are set). */
export function doseText(i: Pick<ProgrammeItem, 'sets' | 'reps' | 'hold_seconds' | 'frequency'>): string {
  const parts: string[] = [];
  if (i.sets && i.reps) parts.push(`${i.sets} ${i.sets === 1 ? 'set' : 'sets'} × ${i.reps} ${i.reps === 1 ? 'rep' : 'reps'}`);
  else if (i.sets) parts.push(`${i.sets} ${i.sets === 1 ? 'set' : 'sets'}`);
  else if (i.reps) parts.push(`${i.reps} ${i.reps === 1 ? 'rep' : 'reps'}`);
  if (i.hold_seconds) parts.push(`hold ${i.hold_seconds} s`);
  if (i.frequency) parts.push(i.frequency);
  return parts.join(' · ');
}

/** A programme item from a library exercise, with its usual dose. */
export function itemFromExercise(e: Exercise): ProgrammeItem {
  return {
    exercise_id: e.id, name: e.name, instructions: e.instructions, image_path: e.image_path,
    sets: e.default_sets, reps: e.default_reps, hold_seconds: e.default_hold_seconds, frequency: e.default_frequency, notes: null,
  };
}

/** Library search: every word must appear in the name, area or instructions. */
export function matchesExercise(e: Pick<Exercise, 'name' | 'body_area' | 'instructions'>, query: string): boolean {
  const hay = `${e.name} ${bodyAreaLabel(e.body_area)} ${e.instructions}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** File name for the PDF: "Exercises-Thabo-Molefe-2026-11-30.pdf" */
export function programmeFileName(firstName: string, lastName: string, dateIso: string): string {
  const clean = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `Exercises-${[clean(firstName), clean(lastName)].filter(Boolean).join('-')}-${dateIso}.pdf`;
}

export function programmeShareText(firstName: string, practiceName: string): string {
  return `Hi ${firstName}, here are your home exercises. Do them as shown, and stop and let us know if anything causes sharp or increasing pain. ${practiceName}`;
}

type Starter = Pick<Exercise, 'name' | 'body_area' | 'instructions' | 'default_sets' | 'default_reps' | 'default_hold_seconds' | 'default_frequency'>;
const s = (name: string, body_area: BodyArea, instructions: string, sets: number | null, reps: number | null, hold: number | null, freq = 'Once a day'): Starter =>
  ({ name, body_area, instructions, default_sets: sets, default_reps: reps, default_hold_seconds: hold, default_frequency: freq });

/** Common exercises to start the library with. The physio reviews, edits or retires them. */
export const STARTER_EXERCISES: Starter[] = [
  s('Chin tucks', 'neck', 'Sit tall. Gently draw your chin straight back, as if making a double chin. Keep your eyes level. Relax and repeat.', 2, 10, 5),
  s('Upper trapezius stretch', 'neck', 'Sit tall and hold the side of the chair with one hand. Tilt your ear towards the other shoulder until you feel a stretch. Do both sides.', 1, 3, 30),
  s('Neck rotation', 'neck', 'Sit tall. Slowly turn your head to look over one shoulder as far as is comfortable, then the other.', 2, 10, null),
  s('Pendulum swings', 'shoulder', 'Lean forward with your good hand on a table. Let the sore arm hang and gently swing it in small circles, then forwards and back.', 2, 10, null, 'Twice a day'),
  s('Scapular squeezes', 'shoulder', 'Sit or stand tall. Squeeze your shoulder blades back and down together without shrugging. Relax and repeat.', 2, 10, 5),
  s('Wall slides', 'shoulder', 'Stand facing a wall with your forearms on it. Slowly slide your arms up as far as is comfortable, then back down.', 2, 10, null),
  s('Band external rotation', 'shoulder', 'Elbow bent at your side, a rolled towel under the arm. Hold a band and turn your forearm outwards, keeping the elbow in. Return slowly.', 3, 12, null),
  s('Wrist flexor stretch', 'elbow_wrist_hand', 'Arm straight in front, palm up. With the other hand gently bend the wrist back until you feel a stretch in the forearm.', 1, 3, 30),
  s('Pelvic tilts', 'back', 'Lie on your back, knees bent. Gently flatten your lower back into the floor by tightening your tummy. Relax and repeat.', 2, 10, 5),
  s('Knee to chest stretch', 'back', 'Lie on your back. Bring one knee towards your chest and hold it with both hands. Do both sides.', 1, 3, 30),
  s('Cat–camel', 'back', 'On hands and knees, slowly arch your back up towards the ceiling, then let it gently sag. Move within comfort.', 2, 10, null),
  s('Bird dog', 'core', 'On hands and knees, keep your back level. Reach one arm forward and the opposite leg back. Hold, return, swap sides.', 2, 10, 5),
  s('Dead bug', 'core', 'Lie on your back, arms up, knees bent at 90°. Keep your lower back down and slowly lower opposite arm and leg. Swap sides.', 2, 10, null),
  s('Plank', 'core', 'On your forearms and toes (or knees), keep a straight line from head to heels. Breathe normally.', 3, null, 20),
  s('Glute bridge', 'hip', 'Lie on your back, knees bent, feet flat. Squeeze your buttocks and lift your hips until your body is straight. Lower slowly.', 3, 10, null),
  s('Clamshells', 'hip', 'Lie on your side, knees bent, heels together. Keeping your feet together, lift the top knee. Lower slowly.', 3, 12, null),
  s('Hip flexor stretch', 'hip', 'Kneel on one knee, the other foot in front. Tuck your pelvis under and gently move forward until you feel a stretch at the front of the hip.', 1, 3, 30),
  s('Quadriceps sets', 'knee', 'Sit with your leg straight. Tighten the muscle on the front of the thigh, pushing the back of the knee down. Hold, then relax.', 3, 10, 5, 'Twice a day'),
  s('Straight leg raise', 'knee', 'Lie on your back, other knee bent. Tighten the thigh of the straight leg and lift it to the height of the bent knee. Lower slowly.', 3, 10, null),
  s('Heel slides', 'knee', 'Lie on your back. Slowly slide your heel towards your buttock to bend the knee, then slide it back out.', 2, 15, null, 'Twice a day'),
  s('Wall squat', 'knee', 'Back against a wall, feet a step forward. Slide down until your knees are slightly bent, keeping them over your toes. Push back up.', 3, 10, null),
  s('Step-ups', 'knee', 'Step up onto a low step with one leg, then step down slowly. Hold a rail if you need to.', 3, 10, null),
  s('Ankle pumps', 'ankle_foot', 'Sitting or lying, point your toes away and then pull them towards you, moving only at the ankle.', 2, 20, null, '3 times a day'),
  s('Calf raises', 'ankle_foot', 'Hold a counter for balance. Rise up onto your toes, then lower slowly.', 3, 15, null),
  s('Calf stretch', 'ankle_foot', 'Hands on a wall, one foot back with the heel down and knee straight. Lean forward until you feel a stretch in the calf.', 1, 3, 30),
  s('Single-leg stand', 'balance', 'Stand near a counter and lift one foot. Keep your balance, touching the counter only if needed. Swap legs.', 1, 3, 30),
  s('Walking', 'general', 'Walk at a comfortable pace on a flat surface. Build up the time gradually.', null, null, null),
];

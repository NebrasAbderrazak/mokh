/** Something Mokh offers to save. Nothing is written before the person taps it. */
export type Card = {
  id: string;
  kind: "reminder" | "expense" | "memory";
  title: string;
  amount: number | null; // in their currency
  category: string | null;
  when: string | null; // reminders: ISO
};
/** One thing that matters on a photo, with the words it comes from. */
export type Point = { title: string; note: string; quote: string | null; date: { day: string; daysLeft: number; quotes: string[] } | null };

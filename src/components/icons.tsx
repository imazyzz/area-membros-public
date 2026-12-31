// Decorative inline icons; the accessible name always comes from the control's t() label.
const base = { fill: "none", stroke: "currentColor", strokeWidth: 2, "aria-hidden": true, viewBox: "0 0 24 24" } as const;

export const PlayIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M7 4v16l13-8z" /></svg>
);
export const PauseIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>
);
export const NextIcon = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M5 5v14l10-7zM17 5h2v14h-2z" /></svg>
);
export const BackIcon = () => (
  <svg width={24} height={24} {...base} strokeWidth={1.8}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
);
export const ForwardIcon = () => (
  <svg width={24} height={24} {...base} strokeWidth={1.8}><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
);
export const CheckIcon = () => (
  <svg width={16} height={16} {...base} strokeWidth={2.5}><path d="m5 12 5 5 9-10" /></svg>
);
export const LockIcon = () => (
  <svg width={22} height={22} {...base}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
);
export const DocIcon = () => (
  <svg width={16} height={16} {...base}><path d="M14 3H6v18h12V7z" /><path d="M14 3v4h4" /></svg>
);
export const HomeIcon = () => (
  <svg width={22} height={22} {...base}><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>
);
export const SearchIcon = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} {...base}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);
export const UserIcon = () => (
  <svg width={22} height={22} {...base}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
);
export const ChevronIcon = ({ dir }: { dir: "left" | "right" }) => (
  <svg width={20} height={20} {...base}><path d={dir === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} /></svg>
);

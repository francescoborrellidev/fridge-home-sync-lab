const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
    <path
      d={path}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const PencilIcon = () => <Icon path="m4 20 4-1L19 8l-3-3L5 16l-1 4Zm10-13 3 3" />;
export const BinIcon = () => <Icon path="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5" />;
export const TickIcon = () => <Icon path="m5 13 4 4L19 7" />;
export const PhoneIcon = () => <Icon path="M7 3h10v18H7zM11 18h2" />;

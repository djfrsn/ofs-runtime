/** The kit's own marks. Each is decoration: the control that holds one has a name of its own. */
import "./kit.css";

function Icon(props: { readonly path: string }) {
  return (
    <svg className="kit-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d={props.path}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const CloseIcon = () => <Icon path="M4 4l8 8M12 4l-8 8" />;
export const ChevronIcon = () => <Icon path="M4 6l4 4 4-4" />;
export const CheckIcon = () => <Icon path="M3 8.5l3.5 3.5L13 5" />;

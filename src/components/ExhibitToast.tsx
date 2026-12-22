interface ExhibitToastProps {
  visible: boolean;
}

export function ExhibitToast({ visible }: ExhibitToastProps) {
  return (
    <div
      className="exhibit-toast"
      data-visible={visible ? 'true' : 'false'}
      role="status"
      aria-live="polite"
    >
      Exhibit Mode · Press H to restore
    </div>
  );
}

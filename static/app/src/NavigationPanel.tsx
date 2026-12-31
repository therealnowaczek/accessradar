import { Box } from '@atlaskit/primitives';
import { useEffect, type ReactNode } from 'react';
import Modal, { ModalBody, ModalHeader, ModalTitle, ModalTransition } from '@atlaskit/modal-dialog';

export function NavigationPanel({
  open,
  close,
  title,
  closeLabel,
  children,
}: {
  open: boolean;
  close: () => void;
  title: string;
  closeLabel: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const compact = window.matchMedia('(max-width: 1023px)');
    if (!compact.matches) {
      close();
      return;
    }
    compact.addEventListener('change', close);
    return () => compact.removeEventListener('change', close);
  }, [open, close]);
  return (
    <ModalTransition>
      {open && (
        <Modal width="small" onClose={close}>
          <ModalHeader hasCloseButton closeButtonLabel={closeLabel}>
            <ModalTitle>{title}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <Box data-radrly-navigation-panel="">{children}</Box>
          </ModalBody>
        </Modal>
      )}
    </ModalTransition>
  );
}

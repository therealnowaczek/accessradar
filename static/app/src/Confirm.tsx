import { ProgressButton } from './ProgressButton';
import { t } from './i18n';
import { useCallback, useState, type ReactNode } from 'react';
import Button from '@atlaskit/button/default/button';
import ModalDialog, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
} from '@atlaskit/modal-dialog';

type ConfirmRequest = {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  /** May be async. Handle errors inside (toast); the dialog closes once it settles. */
  onConfirm: () => Promise<unknown> | void;
};

/**
 * Standard confirmation for destructive actions: an ADS modal with a danger confirm button.
 * Usage: `const [confirmDialog, confirm] = useConfirm();` render `{confirmDialog}` once and call
 * `confirm({ title, body, confirmLabel, onConfirm })`.
 */
export function useConfirm(): [ReactNode, (request: ConfirmRequest) => void] {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = useCallback((next: ConfirmRequest) => setRequest(next), []);
  const close = () => {
    if (!busy) setRequest(null);
  };

  const dialog = (
    <ModalTransition>
      {request ? (
        <ModalDialog width="small" onClose={close}>
          <ModalHeader hasCloseButton={!busy} closeButtonLabel={t('adminNav.close')}>
            <ModalTitle appearance="danger">{request.title}</ModalTitle>
          </ModalHeader>
          <ModalBody>{request.body}</ModalBody>
          <ModalFooter>
            {/* Modals follow the Atlaskit default: right-aligned footer, Cancel then the primary. */}
            <Button appearance="subtle" isDisabled={busy} onClick={close}>
              {t('confirm.cancel')}
            </Button>
            <ProgressButton
              appearance="danger"
              busy={busy}
              isDisabled={busy}
              onClick={() => {
                setBusy(true);
                void Promise.resolve(request.onConfirm()).finally(() => {
                  setBusy(false);
                  setRequest(null);
                });
              }}
            >
              {request.confirmLabel}
            </ProgressButton>
          </ModalFooter>
        </ModalDialog>
      ) : null}
    </ModalTransition>
  );

  return [dialog, ask];
}

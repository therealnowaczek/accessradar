import { useId, useState } from 'react';
import Button from '@atlaskit/button/default/button';
import ModalDialog, {
  ModalBody,
  ModalHeader,
  ModalTitle,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import { Stack, Text } from '@atlaskit/primitives';
import { ProgressButton } from './ProgressButton';
import DownloadIcon from '@atlaskit/icon/core/download';
import { t } from './i18n';
export type ExportActions = {
  onCsv: () => void;
  onPdf?: () => void;
  onMarkdown?: () => void;
  onJson?: () => void;
  /** Additional file types of the same page, e.g. the Advanced evidence pack. */
  extraItems?: Array<{ label: string; description: string; onClick: () => void }>;
  isDisabled?: boolean;
  isLoading?: boolean;
  label?: string;
};

export function ExportMenu({
  onCsv,
  onPdf,
  onMarkdown,
  onJson,
  extraItems,
  isDisabled,
  isLoading,
  label = t('snapshots.export'),
}: ExportActions) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const options = [
    { label: t('components.csv'), description: t('components.spreadsheetUtf8'), onClick: onCsv },
    {
      label: t('components.pdf'),
      description: t('components.evidencePackForAuditors'),
      onClick: onPdf,
    },
    {
      label: t('components.markdown'),
      description: t('components.markdownTableForDocsAndChat'),
      onClick: onMarkdown,
    },
    {
      label: t('components.json'),
      description: t('components.structuredDataSchemaV1'),
      onClick: onJson,
    },
    ...(extraItems ?? []),
  ];
  return (
    <>
      <ProgressButton
        busy={isLoading}
        iconBefore={DownloadIcon}
        isDisabled={isDisabled}
        aria-haspopup="dialog"
        aria-disabled={!!(isDisabled || isLoading)}
        aria-busy={!!isLoading}
        onClick={() => {
          if (!isLoading && !isDisabled) setOpen(true);
        }}
      >
        {label}
      </ProgressButton>
      <ModalTransition>
        {open ? (
          <ModalDialog width="small" onClose={() => setOpen(false)}>
            <ModalHeader hasCloseButton closeButtonLabel={t('adminNav.close')}>
              <ModalTitle>{label}</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.150">
                {options.map(({ label: format, description, onClick }, index) =>
                  onClick ? (
                    <Stack key={format} alignInline="start" space="space.050">
                      <Button
                        aria-describedby={id + '-' + index}
                        isDisabled={isDisabled || isLoading}
                        onClick={() => {
                          setOpen(false);
                          onClick();
                        }}
                      >
                        {format}
                      </Button>
                      <span id={id + '-' + index}>
                        <Text color="color.text.subtle">{description}</Text>
                      </span>
                    </Stack>
                  ) : null,
                )}
              </Stack>
            </ModalBody>
          </ModalDialog>
        ) : null}
      </ModalTransition>
    </>
  );
}

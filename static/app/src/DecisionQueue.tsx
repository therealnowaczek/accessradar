import { CharacterCounter, RequiredAsterisk } from '@atlaskit/form';
import { counterText } from './counterText';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box, Inline, Stack, Text } from '@atlaskit/primitives';
import Button from '@atlaskit/button/default/button';
import Checkbox from '@atlaskit/checkbox';
import Modal, {
  ModalHeader,
  ModalTitle,
  ModalBody,
  ModalFooter,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import ProgressBar from '@atlaskit/progress-bar';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import { ErrorMessage } from '@atlaskit/form';
import Textarea from '@atlaskit/textarea';
import { validateDecisionInput } from '../../../src/engine/exceptions';
import { call, errorText, type ReviewItem } from './api';
import { eligible, stillCurrent, writeBatches, type Action, type Receipt } from './reviewBatch';
import { t } from './i18n';
import { useToast } from './Toast';
import { dateHelper, DateField, FormField, RequiredLegend } from './ui';
import { timeZone } from './format';
import { NOTE_MAX_LENGTH } from './formRules';

type Scope = {
  id?: string;
  assigned?: boolean;
  items: ReviewItem[];
  filters?: string;
  disabled: boolean;
  requireKeepNote?: boolean;
  reload: () => Promise<boolean>;
};
type Request = { targets: ReviewItem[]; action: Action; here: number; single: boolean };
type Progress = {
  done: number;
  total: number;
  state: 'writing' | 'interrupted' | 'outdated' | 'failed' | 'refreshing';
};
type Detail = {
  review?: { id: string; status: string } | null;
  assignment?: { reviewId: string; status: string } | null;
  items: ReviewItem[];
  requireKeepNote?: boolean;
};

export function decisionLabel(action: Action) {
  return t(
    action === 'keep'
      ? 'projectReview.keep'
      : action === 'revoke'
        ? 'queue.mark'
        : 'reviews.grantException',
  );
}

export function expiryError(date: string) {
  if (!date) return '';
  try {
    validateDecisionInput({
      decision: 'exception',
      note: '0123456789',
      expiresAt: date,
      tz: timeZone(),
    });
    return '';
  } catch (e) {
    return errorText(e);
  }
}

function ConfirmDecision({
  request,
  requireNote,
  afterClose,
  close,
  save,
}: {
  request: Request;
  requireNote: boolean;
  afterClose: (element: HTMLElement) => void;
  close: () => void;
  save: (note: string, expiresOn: string) => void;
}) {
  const { targets, action, here, single } = request;
  const [note, setNote] = useState(single ? (targets[0].note ?? '') : '');
  const [date, setDate] = useState('');
  const [touched, setTouched] = useState(false);
  const [invalidDate, setInvalidDate] = useState(false);
  const nested = useRef<Event | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const needsNote = action !== 'keep' || requireNote;
  const invalidNote = needsNote && note.trim().length < 10;
  const invalid = note.length > NOTE_MAX_LENGTH || invalidNote;
  const showNoteError = note.length > NOTE_MAX_LENGTH || (touched && invalidNote);
  const badDate = useMemo(() => (action === 'exception' ? expiryError(date) : ''), [date, action]);
  const prior = targets.filter((row) => row.decision).length;
  const count = targets.length;
  const title = single ? targets[0].subject.name : t('queue.change', { count });
  return (
    <Modal
      width="medium"
      autoFocus={cancel}
      // A quick write can remove the opener during the exit animation. The
      // queue restores that opener on cancel or chooses the next result on save.
      shouldReturnFocus={false}
      onCloseComplete={afterClose}
      onClose={(event) => {
        if ('key' in event && event.key === 'Escape') {
          const native = 'nativeEvent' in event ? event.nativeEvent : event;
          if (
            native === nested.current ||
            event.defaultPrevented ||
            native.isComposing ||
            native.repeat
          )
            return;
        }
        close();
      }}
    >
      <ModalHeader hasCloseButton closeButtonLabel={t('adminNav.close')}>
        <ModalTitle isMultiline>{title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Box
          onKeyDownCapture={(e: React.KeyboardEvent) => {
            if (
              e.key === 'Escape' &&
              e.target instanceof Element &&
              e.target.closest('[aria-expanded="true"]')
            )
              nested.current = e.nativeEvent;
          }}
        >
          <Stack space="space.200">
            <Text weight="medium">{decisionLabel(action)}</Text>
            {count > here ? (
              <Text as="p">{t('queue.scope', { here, elsewhere: count - here })}</Text>
            ) : null}
            <Text as="p">{t('queue.effect')}</Text>
            {needsNote ? <RequiredLegend /> : null}
            {prior > 0 && !single ? (
              <SectionMessage appearance="warning" iconLabel={t('message.warning')}>
                <Text as="p">{t('queue.overwrite', { count: prior })}</Text>
              </SectionMessage>
            ) : !single && count > 1 ? (
              <Text as="p">{t('reviews.oneJustificationAppliesToEverySelected')}</Text>
            ) : null}
            <FormField
              label={
                <>
                  {t('reviews.justification')}
                  {needsNote ? <RequiredAsterisk /> : null}
                </>
              }
              helper={needsNote ? t('reviews.requiredAtLeast10CharactersBecomes') : t('queue.kept')}
            >
              {(id, help) => (
                <>
                  <Textarea
                    id={id}
                    resize="vertical"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    onBlur={() => setTouched(true)}
                    isRequired={needsNote}
                    isInvalid={showNoteError}
                    aria-invalid={showNoteError}
                    aria-describedby={[
                      help,
                      id + '-character-counter',
                      touched && invalidNote ? id + '-error' : null,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  />
                  <CharacterCounter
                    inputId={id}
                    currentValue={note}
                    maxCharacters={NOTE_MAX_LENGTH}
                    {...counterText(note, NOTE_MAX_LENGTH)}
                  />
                  {touched && invalidNote ? (
                    <Box id={id + '-error'}>
                      <ErrorMessage iconLabel={t('message.error')}>
                        {t('reviews.addAJustificationAtLeast10')}
                      </ErrorMessage>
                    </Box>
                  ) : null}
                </>
              )}
            </FormField>
            {action === 'exception' ? (
              <FormField
                label={
                  <>
                    {t('reviews.expiresOn')}
                    <RequiredAsterisk />
                  </>
                }
                helper={t('reviewsView.expiresHelper', {
                  dateHelper: dateHelper(),
                  registered: t('exceptions.registeredOnSave'),
                })}
              >
                {(id, help) => (
                  <>
                    <DateField
                      required
                      label={t('reviews.expiresOn')}
                      id={id}
                      describedBy={badDate ? help + ' ' + id + '-error' : help}
                      value={date}
                      onChange={setDate}
                      onInvalidChange={setInvalidDate}
                    />
                    {badDate ? (
                      <Box id={id + '-error'}>
                        <ErrorMessage iconLabel={t('message.error')}>{badDate}</ErrorMessage>
                      </Box>
                    ) : null}
                  </>
                )}
              </FormField>
            ) : null}
          </Stack>
        </Box>
      </ModalBody>
      <ModalFooter>
        <Button ref={cancel} appearance="subtle" onClick={close}>
          {t('confirm.cancel')}
        </Button>
        <Button
          appearance="primary"
          isDisabled={invalid || (action === 'exception' && (!date || !!badDate || invalidDate))}
          onClick={() => save(note.trim(), date)}
        >
          {decisionLabel(action)}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function Quantity({ value, reserve }: { value: string; reserve: string }) {
  return (
    <span className="ar-quantity" data-reserve={reserve}>
      <span>{value}</span>
    </span>
  );
}

/** The review and the delegated project use the same controls, with separate server authorization. */
export function useDecisionQueue({
  id,
  items,
  filters = '',
  disabled,
  assigned = false,
  reload,
  requireKeepNote = false,
}: Scope) {
  const toast = useToast();
  const [chosen, setChosen] = useState(() => new Set<number>());
  const [request, setRequest] = useState<Request | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const writing = useRef(false);
  const current = useRef(id);
  const region = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const returnFocus = useRef<number | null>(null);
  const all = items.filter((i) => eligible(i, assigned));
  const picked = all.filter((i) => chosen.has(i.idx));
  const ready = !disabled && !progress && !!id;
  const working = progress?.state === 'writing' || progress?.state === 'refreshing';
  const clear = () => setChosen(new Set());
  useLayoutEffect(() => {
    clear();
  }, [id, filters]);
  useEffect(() => {
    current.current = id;
    return () => {
      current.current = undefined;
    };
  }, [id]);
  // The dialog may still be restoring its trigger after a fast server response.
  // Wait for that focus scope to leave before choosing the next result.
  const resume = () => {
    if (closing.current) return;
    if (returnFocus.current !== null) {
      const index = returnFocus.current;
      returnFocus.current = null;
      const parent = region.current?.nextElementSibling;
      const buttons = parent?.querySelectorAll<HTMLElement>(
        '[data-ar-select] input:not(:disabled),[data-ar-results] button:not(:disabled)',
      );
      const target =
        buttons?.[Math.min(index, buttons.length - 1)] ??
        region.current?.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)') ??
        region.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    } else
      region.current
        ?.querySelector<HTMLElement>('[data-ar-recover] button,[data-ar-recover] a')
        ?.focus();
  };
  useLayoutEffect(() => {
    if (!working && !request && (!disabled || progress)) resume();
  }, [working, request, disabled, progress]);
  const afterClose = (dialog: HTMLElement) => {
    const trigger = opener.current;
    opener.current = null;
    // onCloseComplete fires before the focus scope is removed. Wait for
    // unmount and avoid racing a second, automatic return to a stale trigger.
    const restore = () => {
      if (!region.current?.isConnected) return;
      if (dialog?.isConnected) {
        window.requestAnimationFrame(restore);
        return;
      }
      if (!closing.current) {
        const target =
          trigger?.isConnected && !trigger.matches(':disabled') ? trigger : region.current;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'nearest' });
        return;
      }
      closing.current = false;
      if (returnFocus.current === null && !region.current.querySelector('[data-ar-recover]')) {
        region.current.focus({ preventScroll: true });
      } else {
        resume();
      }
    };
    window.requestAnimationFrame(restore);
  };
  const toggle = (indices: number[], select: boolean) => {
    if (!ready) return;
    setChosen((old) => {
      const next = new Set(old);
      for (const n of indices) {
        if (select) next.add(n);
        else next.delete(n);
      }
      return next;
    });
  };
  const ask = (
    targets: ReviewItem[],
    action: Action,
    here: number,
    single = false,
    trigger?: HTMLElement | null,
  ) => {
    if (!ready || !targets.length || request) return;
    opener.current =
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setRequest({ targets, action, here, single });
  };
  const refresh = async () => {
    if (writing.current || working || !progress) return;
    writing.current = true;
    clear();
    setProgress({ ...progress, state: 'refreshing' });
    if (await reload()) {
      returnFocus.current = 0;
      setProgress(null);
    } else setProgress({ ...progress, state: 'failed' });
    writing.current = false;
  };
  const submit = async (note: string, date: string) => {
    if (!request || writing.current || !id || !ready) return;
    writing.current = true;
    const { targets, action } = request;
    const ids = targets.map((i) => i.idx);
    const total = ids.length;
    const oldRows =
      region.current?.nextElementSibling?.querySelectorAll<HTMLElement>('[data-ar-select]');
    const position = Array.from(oldRows ?? []).findIndex((el) =>
      ids.includes(Number(el.dataset.arSelect)),
    );
    closing.current = true;
    setRequest(null);
    setProgress({ done: 0, total, state: 'writing' });
    try {
      const fresh = await call<Detail>(
        assigned ? 'getMyAssignment' : 'getReview',
        assigned ? {} : { id },
      );
      if (current.current !== id) return;
      if (
        fresh.review?.id !== id ||
        fresh.review.status === 'signed' ||
        (assigned && (fresh.assignment?.reviewId !== id || fresh.assignment.status !== 'open')) ||
        (action === 'keep' && fresh.requireKeepNote && note.length < 10) ||
        !stillCurrent(targets, fresh.items)
      ) {
        setProgress({ done: 0, total, state: 'outdated' });
        return;
      }
      const result = await writeBatches(
        ids,
        async (idxs) => {
          if (current.current !== id) throw new Error('Review changed');
          return call<Receipt>(assigned ? 'decideAssignedItems' : 'decideItems', {
            ...(assigned ? { reviewId: id } : { id }),
            idxs,
            decision: action,
            tz: timeZone(),
            ...(note ? { note } : {}),
            ...(action === 'exception' ? { expiresAt: date } : {}),
          });
        },
        (done) => setProgress({ done, total, state: 'writing' }),
      );
      if (current.current !== id) return;
      if (!result.complete) {
        setProgress({ done: result.done, total, state: 'interrupted' });
        return;
      }
      toast.success(t('reviewsView.decisionsUpdated', { count: total }));
      clear();
      setProgress({ done: total, total, state: 'refreshing' });
      if (await reload()) {
        returnFocus.current = Math.max(0, position);
        setProgress(null);
      } else setProgress({ done: total, total, state: 'failed' });
    } catch {
      setProgress({ done: 0, total, state: 'failed' });
    } finally {
      writing.current = false;
    }
  };
  const checkbox = (item: ReviewItem) =>
    eligible(item, assigned) ? (
      <span data-ar-select={item.idx}>
        <Checkbox
          aria-label={t('queue.item', {
            name: item.subject.name,
            place: item.project?.key ?? item.groupName ?? t('reviews.site'),
          })}
          isChecked={chosen.has(item.idx)}
          isDisabled={!ready}
          onChange={(event) => toggle([item.idx], event.target.checked)}
        />
      </span>
    ) : null;
  const toolbar = (keys: string[]) => {
    const visible = new Set(keys);
    const local = all.filter((i) => visible.has(String(i.idx))).map((i) => i.idx);
    const here = local.filter((idx) => chosen.has(idx)).length;
    const count = all.length;
    const n = picked.length;
    const interrupted = progress?.state === 'interrupted';
    const label =
      progress?.state === 'writing'
        ? t('queue.progress', { done: progress.done, total: progress.total })
        : t('queue.refreshing');
    const buttons: Action[] = assigned ? ['keep', 'revoke'] : ['keep', 'revoke', 'exception'];
    return (
      <div ref={region} tabIndex={-1} aria-label={t('queue.page')} role="group">
        <Stack space="space.150">
          <div className="ar-queue">
            <div data-ar-actions="" aria-hidden={working || undefined}>
              <Stack space="space.100">
                <Inline space="space.200" alignBlock="center" shouldWrap>
                  <Checkbox
                    label={
                      <Quantity
                        value={t('queue.pageCount', { selected: here, total: local.length })}
                        reserve={t('queue.pageCount', { selected: 50, total: 50 })}
                      />
                    }
                    isChecked={local.length > 0 && here === local.length}
                    isIndeterminate={here > 0 && here < local.length}
                    isDisabled={!ready || !local.length}
                    onChange={() => toggle(local, here !== local.length)}
                  />
                  <span role="status" aria-atomic="true">
                    <Text weight="medium">
                      <Quantity
                        value={t('queue.selected', { selected: n, total: count })}
                        reserve={t('queue.selected', { selected: count, total: count })}
                      />
                    </Text>
                  </span>
                </Inline>
                <Inline alignBlock="center" shouldWrap space="space.075">
                  <Button
                    appearance="subtle"
                    isDisabled={!ready || n === count}
                    onClick={() =>
                      toggle(
                        all.map((i) => i.idx),
                        true,
                      )
                    }
                  >
                    {t('queue.all', { count })}
                  </Button>
                  <Button appearance="subtle" isDisabled={!ready || !n} onClick={clear}>
                    {t('queue.clear')}
                  </Button>
                  {buttons.map((action) => (
                    <Button
                      key={action}
                      isDisabled={!ready || !n}
                      onClick={() => ask(picked, action, here)}
                    >
                      {decisionLabel(action)}
                    </Button>
                  ))}
                </Inline>
              </Stack>
            </div>
            {working && progress ? (
              <Stack space="space.100">
                <span role="status" aria-atomic="true">
                  {label}
                </span>
                <ProgressBar
                  ariaLabel={label}
                  value={progress.done / progress.total}
                  isIndeterminate={progress.state === 'refreshing'}
                />
              </Stack>
            ) : null}
          </div>
          {progress && !working ? (
            <div data-ar-recover="">
              <SectionMessage
                appearance={interrupted && progress.done > 0 ? 'warning' : 'error'}
                iconLabel={
                  interrupted && progress.done > 0 ? t('message.warning') : t('message.error')
                }
                headingLevel="h2"
                title={t(
                  interrupted
                    ? progress.done
                      ? 'queue.interrupted'
                      : 'queue.unknown'
                    : progress.state === 'outdated'
                      ? 'queue.changed'
                      : 'queue.refreshFailed',
                )}
                actions={
                  <SectionMessageAction onClick={() => void refresh()}>
                    {t('queue.refresh')}
                  </SectionMessageAction>
                }
              >
                <Text as="p">
                  {interrupted
                    ? progress.done
                      ? t('queue.partial', { done: progress.done, total: progress.total })
                      : t('queue.check')
                    : t('queue.outdated')}
                </Text>
              </SectionMessage>
            </div>
          ) : null}
          <ModalTransition>
            {request ? (
              <ConfirmDecision
                request={request}
                requireNote={requireKeepNote}
                afterClose={afterClose}
                close={() => setRequest(null)}
                save={(note, date) => void submit(note, date)}
              />
            ) : null}
          </ModalTransition>
        </Stack>
      </div>
    );
  };
  return {
    checkbox,
    toolbar,
    clear,
    locked: !ready,
    progress: !!progress,
    askSingle: (item: ReviewItem, action: Action, trigger: HTMLElement | null) =>
      ask([item], action, 1, true, trigger),
  };
}

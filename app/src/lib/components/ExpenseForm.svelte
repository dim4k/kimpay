<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { beforeNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import ListGroup from '#lib/components/ui/ListGroup.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import EmojiInput from '#lib/components/ui/EmojiInput.svelte';
  import Modal from '#lib/components/ui/modals/Modal.svelte';
  import Calendar from '#lib/components/ui/Calendar.svelte';
  import IconTile from '#lib/components/ui/IconTile.svelte';
  import ListRow from '#lib/components/ui/ListRow.svelte';
  import SummaryRow from '#lib/components/expense/SummaryRow.svelte';
  import PhotoManager from '#lib/components/PhotoManager.svelte';
  import ParticipantSelector from '#lib/components/ParticipantSelector.svelte';
  import ReceiptScanner from '#lib/components/ReceiptScanner.svelte';
  import SplitEditor from '#lib/components/expense/SplitEditor.svelte';
  import Avatar from '#lib/components/ui/Avatar.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { t, locale } from '#lib/i18n.js';
  import { DEFAULT_EXPENSE_EMOJI, NOTES_MAX_LENGTH } from '#lib/constants.js';

  import { offlineStore } from '#lib/stores/offline.svelte.js';
  import { Calendar as CalendarIcon, Check, ChevronLeft, CircleAlert, CircleCheck, Copy, Repeat, Sparkles, Split, StickyNote, Trash2, UserRound, X } from "@lucide/svelte";
  import { slide } from '#lib/transitions.js';
  import { getActiveKimpayContext } from '#lib/stores/activeKimpay.svelte.js';
  import { CURRENCY_CODES, DEFAULT_CURRENCY, convert, formatAmount, getExchangeRateAt } from '#lib/services/currency.js';
  import { balanceSign } from '#lib/balance.js';
  import { formatAmountField, parseDecimal } from '#lib/utils/amount.js';
  import CurrencySelect from '#lib/components/ui/CurrencySelect.svelte';
  import AmountInput from '#lib/components/ui/AmountInput.svelte';
  import { toasts } from '#lib/stores/toasts.svelte.js';
  import { pendingReceipt } from '#lib/stores/pendingReceipt.js';
  import { haptic } from '#lib/utils/haptic.js';
  import { notifyError } from '#lib/utils/notify.js';
  import type { Expense, SplitMode } from '#lib/types.js';
  import { parseLocalISODate, toLocalISODate } from '#lib/utils/date.js';
  import { buildSplit, checkSplit, memberWeights, newExpenseDefaults } from '#lib/split.js';
  import { findSimilarExpense } from '#lib/utils/suggest.js';
  import { nextRepeatDate, repeatFrequency, REPEAT_FREQUENCIES, type RepeatFrequency } from '#lib/repeat.js';
  import { lighterPhoto, readReceipt, scanErrorKey, type OcrResult } from '#lib/services/ocr.js';
  import { loadKeywords } from '#lib/emoji/search.js';
  import { suggestEmoji } from '#lib/emoji/suggest.js';
  import { confirmDiscard, type DiscardOptions, type ExpenseView } from '#lib/expenseSheet.js';
  import { expenseDraft, type ExpenseDraft } from '#lib/expenseDraft.js';
  import { layout } from '#lib/stores/layout.svelte.js';

  let {
      kimpayId,
      initialData = null,
      template = null,
      scanFirst = false,
      title,
      onDelete,
      onDuplicate,
      onClose,
      onSaved,
      stayOpen = false,
  }: {
      kimpayId: string;
      initialData?: Expense | null;
      /** A new expense filled in from this one (duplicate), dated today, without its photos */
      template?: Expense | null;
      /** Opened to read a receipt (app icon's shortcut): the photo button first */
      scanFirst?: boolean;
      /** Title of the sheet */
      title: string;
      /** Editing: "Delete this expense", under the summary */
      onDelete?: (() => void) | undefined;
      /** Editing: "Duplicate", a new expense filled in from this one */
      onDuplicate?: () => void;
      /** The close button: the sheet asks first when something was typed (see `hasChanges`) */
      onClose: () => void;
      /** Saved (except "save and add another"): the sheet closes */
      onSaved: () => void;
      /** Editing beside the list (computers): saved, the expense stays open, to read */
      stayOpen?: boolean;
  } = $props();

  // Get ActiveKimpay
  const ctx = getActiveKimpayContext();
  let activeKimpay = $derived(ctx.value);

  // Derive default currency from Kimpay
  let kimpayData = $derived(activeKimpay?.kimpay);
  let defaultCurrency = $derived(kimpayData?.currency ?? DEFAULT_CURRENCY);

  // Form State
  let description = $state("");
  let amount = $state("");
  let icon = $state(DEFAULT_EXPENSE_EMOJI);
  let date = $state(toLocalISODate());
  let payer = $state("");
  let involved = $state<string[]>([]);
  let currency = $state(DEFAULT_CURRENCY);
  // What is recorded: money spent for the group, money received by it, or a
  // reimbursement from one member to another (see the type control on top).
  type Kind = 'expense' | 'reimbursement' | 'income';
  let kind = $state<Kind>('expense');
  let isIncome = $derived(kind === 'income');
  let isReimbursement = $derived(kind === 'reimbursement');
  // A reimbursement: who receives it (`payer` gives it).
  let to = $state("");
  let splitMode = $state<SplitMode>('equal');
  let splitValues = $state<Record<string, number>>({});
  // Free text, under the other settings (a deposit, where the receipt is...).
  let notes = $state("");
  // Repeated (rent, subscriptions): copied by the server this often, "" = not.
  let repeatEvery = $state<RepeatFrequency | ''>('');

  let participants = $derived(activeKimpay?.participants || []);
  let involvedParticipants = $derived(participants.filter(p => involved.includes(p.id)));
  // A couple counting as 2: their shares when split by shares.
  let weights = $derived(memberWeights(participants));
  // Typed as text (decimal keyboard, "," or "." as separator).
  let amountValue = $derived(parseDecimal(amount));
  let splitCheck = $derived(checkSplit(splitMode, splitValues, involved, amountValue, currency));
  let isLoading = $state(false);

  // Photo State (managed by PhotoManager)
  let newPhotos = $state<File[]>([]);
  let existingPhotos = $state<string[]>([]);
  let photosToDelete = $state<string[]>([]);

  let payerParticipant = $derived(participants.find(p => p.id === payer));
  let myId = $derived(activeKimpay?.myParticipantId ?? null);

  // The form is a summary (one line per setting); each setting is changed in
  // a panel of the sheet, with its own history entry: Back closes the panel.
  let view = $derived<ExpenseView>(page.state.expenseSheet?.view ?? 'main');

  function openView(next: ExpenseView) {
      const sheet = page.state.expenseSheet;
      if (!sheet) return;
      goto(window.location.href, { shallow: true, state: { expenseSheet: { ...sheet, view: next } } });
  }

  // Computers, a new expense (a window over the page): what is paid on the
  // left, who and when on the right, a setting opened in place of the right.
  let twoColumns = $derived(!initialData && layout.wide);

  function closeView() {
      if (view !== 'main') history.back();
  }

  // A setting open over the summary (phones, and the panel beside the list):
  // closing the sheet from there (Escape, a tap outside, the handle pulled)
  // goes back to the summary, as its chevron does. Leaving the form is asked
  // from the summary only.
  let inPanel = $derived(view !== 'main' && !twoColumns);

  // A panel opens at its top (the summary may have been scrolled), with the
  // focus on its way back.
  function scrolledToTop(node: HTMLElement) {
      node.scrollIntoView({ block: 'start' });
  }

  function focused(node: HTMLElement) {
      node.focus();
  }

  // Back from a panel: on the row it was opened from.
  let lastView: ExpenseView = 'main';
  $effect(() => {
      const from = lastView;
      lastView = view;
      if (view === 'main' && from !== 'main' && page.state.expenseSheet) document.getElementById(`setting-${from}`)?.focus();
  });

  let payerLabel = $derived(
      isReimbursement ? $t('expense.form.from_label') : isIncome ? $t('expense.form.received_by_label') : $t('expense.form.paid_by_label')
  );
  let toParticipant = $derived(participants.find(p => p.id === to));

  // Editing, an expense can become money received and back (a reimbursement
  // keeps its read-only sheet).
  let kindOptions = $derived<{ value: Kind; label: string }[]>([
      { value: 'expense', label: $t('expense.type.expense') },
      ...(initialData ? [] : [{ value: 'reimbursement' as const, label: $t('expense.type.reimbursement') }]),
      { value: 'income', label: $t('expense.type.income_short') },
  ]);

  // The payment suggested from the payer to someone: who a reimbursement goes
  // to by default, and its amount, offered.
  let suggestedTx = $derived(
      isReimbursement && payer
          ? (activeKimpay?.transactions ?? []).find((tx) => tx.from === payer && (!to || tx.to === to)) ?? null
          : null
  );

  function chooseKind(next: Kind) {
      kind = next;
      if (next !== 'reimbursement') return;
      if (!to || to === payer) to = suggestedTx?.to ?? '';
  }

  function useSuggested() {
      if (!suggestedTx) return;
      to = suggestedTx.to;
      currency = suggestedTx.currency;
      amount = formatAmountField(suggestedTx.amount, $locale);
  }

  // "Balances after: Alice +€8.00 · Bob −€8.00", in the Kimpay currency.
  let afterLine = $derived.by(() => {
      if (!isReimbursement || !payer || !to || amountValue <= 0 || !activeKimpay) return '';
      const value = convert(amountValue, currency, defaultCurrency, activeKimpay.exchangeRates);
      if (value === null) return '';
      const show = (id: string, delta: number) => {
          const balance = (activeKimpay.balances[id] ?? 0) + delta;
          const name = id === myId ? $t('common.you') : participants.find(p => p.id === id)?.name ?? '';
          return `${name} ${balanceSign(balance)}${formatAmount(Math.abs(balance), defaultCurrency, $locale)}`;
      };
      return $t('expense.reimbursement.after', { from: show(payer, value), to: show(to, -value) });
  });
  let viewTitle = $derived(
      view === 'payer' ? payerLabel
      : view === 'to' ? $t('expense.form.to_label')
      : view === 'involved' ? $t('expense.form.for_whom_label')
      : view === 'split' ? $t('expense.split.label')
      : view === 'date' ? $t('expense.form.date_label')
      : view === 'repeat' ? $t('expense.repeat.label')
      : view === 'note' ? $t('expense.note.label')
      : initialData ? title : $t('expense.add.short')
  );

  // The icon follows the description ("Resto" gives 🍽️) until picked by hand
  // or by a scan. `autoIcon` is the icon set that way, null once picked.
  let autoIcon = $state<string | null>(null);
  let iconKeywords = $state<Record<string, string>[]>([]);

  $effect(() => {
      const current = autoIcon;
      if (current === null) return;
      const next = suggestEmoji(description, iconKeywords) ?? DEFAULT_EXPENSE_EMOJI;
      untrack(() => {
          if (icon !== current) autoIcon = null;
          else if (next !== icon) icon = autoIcon = next;
      });
  });

  // What the form held when opened (or last saved): leaving with changes asks first.
  function formState(): string {
      // The amount itself, not how it is written ("12,5" or "12,50").
      return JSON.stringify([description, amountValue, icon, date, payer, involved, currency, kind, to, splitMode, splitValues, newPhotos.length, photosToDelete.length, repeatEvery, notes]);
  }
  let baseline = $state('');
  let isDirty = $derived(baseline !== '' && formState() !== baseline);

  /** Something typed since the form opened (or was last saved), not being saved: closing asks first. */
  export function hasChanges(): boolean {
      return isDirty && !isLoading;
  }
  // Saved or discarded: leave without asking.
  let leaving = false;

  // What each setting held when the form was filled in from the expense
  // edited: the lines changed since are marked.
  function settings() {
      return {
          payer,
          involved: [...involved].sort().join(),
          split: JSON.stringify([splitMode, splitValues]),
          date,
          repeat: repeatEvery as string,
          notes: notes.trim(),
      };
  }
  let seeded = $state.raw<ReturnType<typeof settings> | null>(null);
  let changed = $derived.by(() => {
      if (!seeded) return null;
      const now = settings();
      return {
          payer: now.payer !== seeded.payer,
          involved: now.involved !== seeded.involved,
          split: now.split !== seeded.split,
          date: now.date !== seeded.date,
          repeat: now.repeat !== seeded.repeat,
          notes: now.notes !== seeded.notes,
          photos: newPhotos.length > 0 || photosToDelete.length > 0,
      };
  });

  /** Who a new expense is for, unless chosen: those still taking part, by their shares. */
  function useDefaults() {
      const { involved: ids, split } = newExpenseDefaults(participants);
      involved = ids;
      splitMode = split.mode;
      splitValues = { ...split.values };
  }
  const who = () => JSON.stringify([involved, splitMode, splitValues]);
  let followed: { who: string; currency: string } | null = null;

  // The form may open before the group is loaded, or on the copy kept here
  // (someone joined since): the defaults follow, until another choice is made.
  $effect(() => {
      void [participants, defaultCurrency, activeKimpay?.myParticipantId];
      untrack(() => {
          if (!followed) return;
          const untouched = !isDirty;
          if (who() === followed.who) {
              useDefaults();
              followed.who = who();
          }
          if (currency === followed.currency) currency = followed.currency = defaultCurrency;
          if (!payer && activeKimpay?.myParticipantId) payer = activeKimpay.myParticipantId;
          if (untouched) baseline = formState();
      });
  });

  /**
   * Fills the form in from the expense edited, or the one duplicated (or
   * the defaults of a new one). Again to drop the changes, and once saved
   * or undone while the expense stays open.
   */
  function seed() {
      const source = initialData ?? template;
      splitMode = 'equal';
      splitValues = {};
      newPhotos = [];
      photosToDelete = [];
      existingPhotos = [];
      if (source) {
         description = source.description || "";
         amount = source.amount ? formatAmountField(source.amount, $locale) : "";
         icon = source.icon || DEFAULT_EXPENSE_EMOJI;
         date = initialData?.date ? initialData.date.slice(0, 10) : toLocalISODate();
         payer = source.payer || "";
         involved = source.involved || [];
         currency = source.currency || defaultCurrency;
         kind = source.is_income ? 'income' : 'expense';
         notes = source.notes || "";
         if (source.split && source.split.mode !== 'equal') {
             splitMode = source.split.mode;
             splitValues = { ...source.split.values };
         }

         if (initialData?.photos && Array.isArray(initialData.photos)) {
             existingPhotos = initialData.photos;
         }
         // A duplicate does not repeat: the one it comes from already does.
         repeatEvery = initialData?.repeat_day ? repeatFrequency(initialData.repeat_every) : '';
      } else {
         // New expense: use Kimpay currency
         currency = defaultCurrency;
      }

      // A duplicate keeps the people still in the group.
      if (template) {
          const known = new Set(participants.map(p => p.id));
          involved = involved.filter(id => known.has(id));
          if (!known.has(payer)) payer = "";
      }

      // A new expense: the members still taking part, by their shares.
      followed = null;
      if (!initialData && involved.length === 0) {
          useDefaults();
          followed = { who: who(), currency };
      }

      if (!initialData && !payer && activeKimpay?.myParticipantId) {
          payer = activeKimpay.myParticipantId;
      }

      autoIcon = icon === DEFAULT_EXPENSE_EMOJI ? icon : null;
      baseline = formState();
      seeded = initialData ? settings() : null;
  }

  // A new expense, not a copy: what is typed is kept if the app is unloaded
  // while on another one (see expenseDraft), and taken up again on return.
  let keepsDraft = $derived(!initialData && !template);

  function saveDraft() {
      if (!keepsDraft || document.visibilityState !== 'hidden') return;
      // Being saved, it may well be sent: taken up again, it would be twice.
      if (!isDirty || isLoading || leaving) {
          expenseDraft.clear(kimpayId);
          return;
      }
      expenseDraft.save(kimpayId, {
          description, amount, icon, autoIcon: autoIcon !== null, date, payer, involved, currency,
          kind, to, splitMode, splitValues, repeatEvery, notes,
      });
  }

  function restoreDraft(draft: ExpenseDraft) {
      ({ description, amount, icon, date, currency, kind, to, splitMode, splitValues, repeatEvery, notes } = draft);
      if (draft.payer) payer = draft.payer;
      if (draft.involved.length > 0) involved = draft.involved;
      autoIcon = draft.autoIcon ? icon : null;
      toasts.add($t('draft.restored'), 'info', 7000, { label: $t('draft.clear'), run: clearDraft });
  }

  /** "Clear", on the draft taken up again: an empty form. */
  function clearDraft() {
      expenseDraft.clear(kimpayId);
      if (!alive) return;
      description = "";
      amount = "";
      icon = DEFAULT_EXPENSE_EMOJI;
      date = toLocalISODate();
      payer = "";
      involved = [];
      kind = 'expense';
      to = "";
      repeatEvery = '';
      notes = "";
      filled = { amount: false, description: false };
      scanApplied = null;
      failedScan = null;
      scanError = "";
      seed();
  }

  onMount(() => {
      seed();

      if (autoIcon !== null) {
          const lang = $locale;
          Promise.all([loadKeywords(lang), lang === 'en' ? Promise.resolve({}) : loadKeywords('en')])
              .then((k) => (iconKeywords = k));
      }

      // A receipt picked from the expense list: read it right away.
      const receipt = initialData ? null : pendingReceipt.take();
      if (receipt) {
          scan(receipt);
          return;
      }

      const draft = keepsDraft ? expenseDraft.read(kimpayId, participants.length > 0 ? participants.map((p) => p.id) : null) : null;
      if (draft) restoreDraft(draft);

      // The amount is always typed first: ready for it with a real keyboard (a
      // phone's would cover the form), once the sheet has opened.
      if (keepsDraft && !scanFirst && window.matchMedia('(pointer: fine)').matches) {
          tick().then(() => { if (alive && view === 'main') amountInput?.focus(); });
      }
  });

  // Leaving the page under the sheet (a reload, a link): same question as
  // closing it. Shallow navigations stay on that page (a panel opened or
  // closed, the sheet closed by Back: the sheet asks then, see ExpenseSheet).
  beforeNavigate((nav) => {
      if (nav.shallow || leaving || !isDirty || isLoading) return;
      nav.cancel();
      // Closing or reloading the tab: the browser asks by itself.
      if (nav.willUnload) return;
      const to = nav.to?.url;
      confirmDiscard(() => {
          leaving = true;
          if (nav.type === 'popstate') history.go(nav.delta ?? -1);
          else if (to) goto(to);
      }, discardOptions());
  });

  let isValid = $derived(
      isReimbursement
          ? amountValue > 0 && !!payer && !!to && to !== payer
          : !!description.trim() && amountValue > 0 && !!payer && involved.length > 0 && splitCheck.valid
  );
  // Expenses cannot be edited offline (only created).
  let isOfflineEdit = $derived(!!initialData?.id && offlineStore.isOffline);

  let canSave = $derived(isValid && !isOfflineEdit && !isLoading && (!initialData || isDirty));

  /** Enter in the last field: saved, when it can be. */
  function saveOnEnter(e: KeyboardEvent) {
      // Not while composing (Japanese...); with Ctrl, see the shortcut below.
      if (e.key !== 'Enter' || e.isComposing || e.ctrlKey || e.metaKey || !canSave) return;
      e.preventDefault();
      save();
  }

  /** Enter in the amount: on to the description, or saved when there is none. */
  function amountEntered() {
      if (!isReimbursement) descriptionInput?.focus();
      else if (canSave) save();
  }

  let saveLabel = $derived.by(() => {
      if (isOfflineEdit) return $t('common.offline');
      if (isReimbursement) return $t('expense.reimbursement.save');
      const action = initialData ? $t('expense.form.update_button') : $t('expense.form.save_button');
      return amountValue > 0 ? `${action} · ${formatAmount(amountValue, currency, $locale)}` : action;
  });

  // Why the save button is disabled, when a field is simply empty (the
  // participants and the split explain their own errors).
  let missing = $derived(
      [
          amountValue > 0 ? null : $t('expense.form.missing_amount'),
          isReimbursement ? (to ? null : $t('expense.form.missing_to')) : description.trim() ? null : $t('expense.form.missing_description'),
      ].filter(Boolean).join(', ')
  );

  // What each one pays, when everybody pays the same.
  let perPerson = $derived(
      splitMode === 'equal' && amountValue > 0 && involved.length > 1
          ? $t('expense.form.per_person', { amount: formatAmount(amountValue / involved.length, currency, $locale) })
          : ''
  );

  // The summary of each setting, on its line.
  let involvedSummary = $derived.by(() => {
      if (involved.length === 0) return $t('expense.form.error_select_one');
      if (involved.length === participants.length && participants.length > 1) return $t('expense.form.everyone');
      return involvedParticipants.map(p => p.name).join(', ');
  });

  let splitSummary = $derived.by(() => {
      const { remaining } = splitCheck;
      switch (splitMode) {
          case 'equal':
              return perPerson ? `${$t('expense.split.equal')} · ${perPerson}` : $t('expense.split.equal_summary');
          case 'shares':
              return splitCheck.valid ? $t('expense.split.shares_summary') : $t('expense.split.shares_invalid');
          case 'percent':
              if (remaining > 0) return $t('expense.split.percent_left', { percent: String(remaining) });
              if (remaining < 0) return $t('expense.split.percent_over', { percent: String(-remaining) });
              return $t('expense.split.percent_summary');
          case 'amounts':
              if (remaining > 0) return $t('expense.split.amount_left', { amount: formatAmount(remaining, currency, $locale) });
              if (remaining < 0) return $t('expense.split.amount_over', { amount: formatAmount(-remaining, currency, $locale) });
              return $t('expense.split.amounts_summary');
      }
  });

  let dateSummary = $derived(
      parseLocalISODate(date).toLocaleDateString($locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  );

  // One payer: picking them closes the panel.
  function handlePayerChange(selected: string[]) {
      payer = selected[0] || "";
      if (to === payer) to = "";
      closeView();
  }

  function handleToChange(selected: string[]) {
      to = selected[0] || "";
      closeView();
  }

  function handleInvolvedChange(selected: string[]) {
      involved = selected;
  }

  /** A member added from a panel: chosen there (payer), and ticked among those it is for. */
  async function addMember(name: string, as: 'payer' | 'involved' | 'to') {
      try {
          const added = await activeKimpay.addParticipant(name);
          if (!added) return;
          if (as === 'to') {
              to = added.id;
              closeView();
              return;
          }
          if (as === 'payer') {
              payer = added.id;
              closeView();
          }
          if (!involved.includes(added.id)) involved = [...involved, added.id];
      } catch (e) {
          notifyError(e, "Failed to create participant");
          throw e;
      }
  }

  /** What the form sets of an expense, as saved: to put it back (the toast's "Undo"). */
  function savedSettings(e: Expense): Partial<Expense> {
      return {
          description: e.description,
          amount: e.amount,
          currency: e.currency,
          exchange_rate: e.exchange_rate ?? 0,
          payer: e.payer,
          involved: e.involved,
          split: e.split ?? { mode: 'equal' },
          is_income: !!e.is_income,
          date: e.date,
          icon: e.icon ?? DEFAULT_EXPENSE_EMOJI,
          notes: e.notes ?? '',
          repeat_day: e.repeat_day ?? 0,
          repeat_every: e.repeat_every ?? '',
          repeat_next: e.repeat_next ?? '',
      };
  }

  // The form is still on screen (an "Undo" may come after it closed).
  let alive = true;

  /** Saves the expense, and says so (or why not): true once saved. */
  async function persist(): Promise<boolean> {
      if (!isValid || isOfflineEdit) return false;

      isLoading = true;
      try {
          const split = buildSplit(splitMode, splitValues, involved);
          const expenseData = isReimbursement ? {
              description: $t('balance.reimbursement'),
              amount: amountValue,
              currency,
              exchange_rate: await exchangeRate(),
              payer,
              involved: [to],
              is_reimbursement: true,
              date: new Date(date).toISOString(),
              notes: notes.trim(),
              kimpay: kimpayId,
          } : {
              description: description.trim(),
              amount: amountValue,
              currency,
              exchange_rate: await exchangeRate(),
              payer,
              // Nobody is left out by a 0 share / amount / percent.
              involved: split.values ? involved.filter(id => (split.values![id] ?? 0) > 0) : involved,
              split,
              is_reimbursement: false,
              is_income: isIncome,
              date: new Date(date).toISOString(),
              icon,
              notes: notes.trim(),
              kimpay: kimpayId,
              // Repeated: expenses only (an older repeated income keeps it).
              ...repeatFields(),
          };
          // A reimbursement has no photo.
          // The others are sent lighter (a scanned receipt is the camera's own file).
          const photos = isReimbursement ? [] : await Promise.all(newPhotos.map((photo) => lighterPhoto(photo)));

          if (initialData?.id) {
               const id = initialData.id;
               const before = savedSettings(initialData);
               const group = activeKimpay;
               // Photos added or removed cannot be put back: no "Undo" then.
               const undoable = photos.length === 0 && photosToDelete.length === 0 && !offlineStore.isOffline;
               const result = await group.updateExpense(id, expenseData, photos, photosToDelete);
               if (result === 'queued') {
                   toasts.success($t('toast.queued'));
               } else if (undoable) {
                   const restored = $t('toast.expense_restored');
                   toasts.undoable($t('toast.expense_updated'), $t('common.undo'), async () => {
                       try {
                           await group.updateExpense(id, before);
                           toasts.success(restored);
                           // Still open beside the list, untouched since: as it was.
                           if (alive && !isDirty) seed();
                       } catch (e) {
                           notifyError(e, "Failed to undo the change");
                       }
                   });
               } else {
                   toasts.success($t('toast.expense_updated'));
               }
          } else {
               const result = await activeKimpay.addExpense(expenseData, photos);
               toasts.success($t(
                   // Not seen by the others yet: said as such.
                   result === 'queued' ? (isReimbursement ? 'toast.queued' : 'toast.expense_queued')
                   : isReimbursement ? 'toast.reimbursement_added' : isIncome ? 'toast.income_added' : 'toast.expense_added'
               ));
               if (keepsDraft) expenseDraft.clear(kimpayId);
          }

          haptic('success');
          return true;
      } catch (e) {
          // Says whether the connection failed, with error haptics.
          notifyError(e, "Failed to save the expense");
          return false;
      } finally {
          isLoading = false;
      }
  }

  /** `andNew`: stay on an empty form, for the next one (same people, same day). */
  async function save(andNew = false) {
      if (!(await persist())) return;
      if (andNew) {
          resetForNext();
      } else if (initialData && stayOpen) {
          // Beside the list: the expense as saved, still there to read.
          seed();
      } else {
          leaving = true;
          onSaved();
      }
  }

  /** Saved from the question asked when leaving: what was asked for goes on then. */
  async function saveChanges(): Promise<boolean> {
      const saved = await persist();
      if (saved) baseline = formState();
      return saved;
  }

  /** How to ask before leaving the form: an expense edited can be saved from the question. */
  export function discardOptions(): DiscardOptions {
      return { editing: !!initialData, save: initialData && isValid && !isOfflineEdit ? saveChanges : undefined };
  }

  /** Repeated from its date (the day of the month, or the weekday), from the next copy on. */
  function repeatFields(): Pick<Expense, 'repeat_day' | 'repeat_every' | 'repeat_next'> {
      if (!repeatEvery || !canRepeat) return { repeat_day: 0, repeat_every: '', repeat_next: '' };
      return { repeat_day: Number(date.slice(8, 10)), repeat_every: repeatEvery, repeat_next: `${nextRepeat} 00:00:00.000Z` };
  }

  // The next copy ("YYYY-MM-DD"): the one already planned while neither the
  // frequency nor the date change, else the first one to come.
  let nextRepeat = $derived(
      repeatEvery && initialData?.repeat_day && initialData.repeat_next && initialData.date.slice(0, 10) === date
          && repeatFrequency(initialData.repeat_every) === repeatEvery
          ? initialData.repeat_next.slice(0, 10)
          : repeatEvery ? nextRepeatDate(date, Number(date.slice(8, 10)), toLocalISODate(), repeatEvery) : ''
  );
  // "Every month · next on Nov 14", "Never"
  let repeatSummary = $derived(
      repeatEvery
          ? `${$t(`expense.repeat.${repeatEvery}`)} · ${$t('expense.list.next_on', { date: parseLocalISODate(nextRepeat).toLocaleDateString($locale, { day: 'numeric', month: 'short' }) })}`
          : $t('expense.repeat.never')
  );

  const REPEAT_CHOICES = ['', ...REPEAT_FREQUENCIES] as const;

  // One Tab stop (the choice), then the arrows. They only move: choosing
  // closes the panel.
  function moveInRadios(e: KeyboardEvent) {
      const step = ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, number>)[e.key];
      if (!step) return;
      e.preventDefault();
      const radios = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]')];
      const at = radios.indexOf(document.activeElement as HTMLElement);
      radios[(at + step + radios.length) % radios.length]?.focus();
  }

  function chooseRepeat(every: RepeatFrequency | '') {
      repeatEvery = every;
      closeView();
  }
  // Expenses repeat; money received only when it already did (before the type control).
  let canRepeat = $derived(kind === 'expense' || (isIncome && !!initialData?.repeat_day));
  // Copied already: the repetition goes on from the copy (the latest one).
  let repeatedLater = $derived(!!initialData && (activeKimpay?.expenses ?? []).some((e) => e.repeat_of === initialData!.id));

  let amountInput = $state<HTMLInputElement | null>(null);
  let descriptionInput = $state<HTMLInputElement | null>(null);
  // The phone keyboard's Enter key says what it does.
  $effect(() => {
      if (amountInput) amountInput.enterKeyHint = isReimbursement ? 'done' : 'next';
  });

  /** What changes from one expense to the next is cleared; who and when stay. */
  function resetForNext() {
      description = "";
      amount = "";
      icon = autoIcon = DEFAULT_EXPENSE_EMOJI;
      newPhotos = [];
      repeatEvery = '';
      notes = "";
      filled = { amount: false, description: false };
      scanApplied = null;
      scanError = "";
      failedScan = null;
      // Exact amounts belonged to that expense; shares and percents still apply.
      if (splitMode === 'amounts') {
          splitMode = 'equal';
          splitValues = {};
      }
      baseline = formState();
      amountInput?.focus();
  }

  /**
   * Rate from the expense currency to the Kimpay's, frozen at the expense
   * date (0 when it cannot be fetched, e.g. offline: today's rate is then
   * used when computing balances). Kept as is when editing an expense whose
   * currency and date did not change.
   */
  async function exchangeRate(): Promise<number> {
      if (currency === defaultCurrency) return 0;
      if (
          initialData?.exchange_rate &&
          initialData.currency === currency &&
          initialData.date.slice(0, 10) === date
      ) {
          return initialData.exchange_rate;
      }
      // A slow rates API must not hold the save: today's rate is used instead.
      const timeout = new Promise<number>((resolve) => setTimeout(() => resolve(0), 6000));
      return Promise.race([getExchangeRateAt(currency, defaultCurrency, date), timeout]);
  }

  // ---------------------------------------------------------------------------
  // Receipt scanner
  // ---------------------------------------------------------------------------

  /** The form as it was before a scan filled it, to undo the scan. */
  interface Snapshot {
      description: string;
      amount: string;
      icon: string;
      date: string;
      currency: string;
      involved: string[];
      splitMode: SplitMode;
      splitValues: Record<string, number>;
      newPhotos: File[];
      autoIcon: string | null;
  }

  /** The photo being read (shown full screen until the result comes back). */
  let scanning = $state<{ file: File; url: string } | null>(null);
  let scanError = $state("");
  /** The photo that could not be read: kept with the expense, to try again. */
  let failedScan = $state.raw<File | null>(null);
  /** Set once a scan filled the form: what to tell, and how to undo it. */
  let scanApplied = $state<{ suggestedFrom: string | null; snapshot: Snapshot } | null>(null);
  /** Fields filled by the scan, highlighted until edited. */
  let filled = $state({ amount: false, description: false });
  // Bumped to ignore the result of a cancelled scan.
  let scanRun = 0;

  // A new expense can be read from a receipt (not money received).
  let showScanButton = $derived(!initialData && kind === 'expense');

  async function scan(file: File) {
      const run = ++scanRun;
      scanError = "";
      failedScan = null;
      scanning = { file, url: URL.createObjectURL(file) };
      try {
          const result = await readReceipt(file, $locale);
          if (run !== scanRun) return;
          applyScan(result, file);
          haptic('success');
      } catch (error) {
          if (run !== scanRun) return;
          console.error('OCR Error:', error);
          haptic('error');
          scanError = $t(scanErrorKey(error));
          failedScan = file;
          keepPhoto(file);
      } finally {
          if (run === scanRun) stopScanning();
      }
  }

  /** The receipt goes with the expense, once however many times it is read. */
  function keepPhoto(photo: File) {
      if (!newPhotos.includes(photo)) newPhotos = [...newPhotos, photo];
  }

  function cancelScan() {
      scanRun++;
      stopScanning();
  }

  function stopScanning() {
      if (scanning) URL.revokeObjectURL(scanning.url);
      scanning = null;
  }

  onDestroy(() => {
      alive = false;
      // Closed (saved or discarded), not unloaded.
      if (keepsDraft) expenseDraft.clear(kimpayId);
      if (scanning) URL.revokeObjectURL(scanning.url);
  });

  function applyScan(result: OcrResult, photo: File) {
      const snapshot: Snapshot = {
          description, amount, icon, date, currency,
          involved: [...involved],
          splitMode,
          splitValues: { ...splitValues },
          newPhotos: [...newPhotos],
          autoIcon,
      };

      description = result.description;
      amount = formatAmountField(result.amount, $locale);
      if (CURRENCY_CODES.includes(result.currency)) currency = result.currency;
      if (result.emoji) {
          icon = result.emoji;
          autoIcon = null;
      }
      // YYYY-MM-DD
      if (result.date) date = result.date;
      keepPhoto(photo);

      // Same shop as a previous expense: suggest the same people (and split).
      const similar = findSimilarExpense(activeKimpay?.expenses ?? [], result.description);
      const known = new Set(participants.map(p => p.id));
      const suggested = similar?.involved?.filter(id => known.has(id)) ?? [];
      if (similar && suggested.length > 0) {
          involved = suggested;
          // Exact amounts belong to that other receipt: keep the proportions only.
          const mode = similar.split?.mode;
          if (mode === 'shares' || mode === 'percent') {
              splitMode = mode;
              splitValues = { ...similar.split!.values };
          } else {
              splitMode = 'equal';
              splitValues = {};
          }
      }

      filled = { amount: true, description: true };
      scanApplied = { suggestedFrom: similar && suggested.length > 0 ? similar.description : null, snapshot };
  }

  function undoScan() {
      if (!scanApplied) return;
      const s = scanApplied.snapshot;
      description = s.description;
      amount = s.amount;
      icon = s.icon;
      date = s.date;
      currency = s.currency;
      involved = s.involved;
      splitMode = s.splitMode;
      splitValues = s.splitValues;
      newPhotos = s.newPhotos;
      autoIcon = s.autoIcon;
      filled = { amount: false, description: false };
      scanApplied = null;
  }
</script>

<!-- Ctrl+Enter (⌘ on Mac): saved; a new one stays open for the next. -->
<svelte:window onkeydown={(e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.defaultPrevented || view !== 'main' || isLoading || (initialData && !isDirty)) return;
    e.preventDefault();
    save(!initialData && !isReimbursement);
}} />
<svelte:document onvisibilitychange={saveDraft} />

<!-- Only on the summary: a panel goes back with its chevron. -->
{#snippet saveFooter()}
    <!-- The one save button, always in reach -->
    <div class="space-y-1.5">
        <Button size="lg" class="w-full" onclick={() => save()} loading={isLoading} disabled={!isValid || isOfflineEdit}>
            {saveLabel}
        </Button>
        {#if missing && !isOfflineEdit}
            <p id="save-missing" class="flex min-h-9 items-center justify-center text-center text-sm text-muted-foreground">
                {$t('expense.form.missing', { fields: missing })}
            </p>
        {:else if !initialData && !isReimbursement}
            <!-- Several in a row (after a trip): stays on the form. -->
            <Button variant="link-block" size="sm" onclick={() => save(true)} disabled={isLoading}>
                {$t('expense.form.save_and_new')}
            </Button>
        {/if}
        {#if initialData}
            <!-- Editing: back to the expense as it was, without a question. -->
            <Button variant="link-block" size="sm" onclick={() => seed()} disabled={isLoading}>
                {$t('expense.form.revert')}
            </Button>
        {/if}
    </div>
{/snippet}

<!-- A setting that does not close by itself once picked (several people,
     figures, a text): its way back to the summary, where the form is saved. -->
{#snippet done(disabled = false)}
    <Button class="mt-4 w-full" onclick={closeView} {disabled}>{$t('common.ok')}</Button>
{/snippet}

<!-- One setting, changed in its panel (over the summary, or in place of
     its right column). -->
{#snippet setting()}
        {#if view === 'payer'}
            <ParticipantSelector
                {participants}
                selected={payer ? [payer] : []}
                mode="single"
                label={payerLabel}
                hideLabel
                onSelectionChange={handlePayerChange}
                onAdd={(name) => addMember(name, 'payer')}
            />
        {:else if view === 'to'}
            <ParticipantSelector
                participants={participants.filter((p) => p.id !== payer)}
                members={participants}
                selected={to ? [to] : []}
                mode="single"
                label={$t('expense.form.to_label')}
                hideLabel
                onSelectionChange={handleToChange}
                onAdd={(name) => addMember(name, 'to')}
            />
        {:else if view === 'involved'}
            <ParticipantSelector
                {participants}
                selected={involved}
                mode="multi"
                label={$t('expense.form.for_whom_label')}
                onSelectionChange={handleInvolvedChange}
                onAdd={(name) => addMember(name, 'involved')}
                showToggleAll={true}
                meId={myId}
            />
            {@render done(involved.length === 0)}
        {:else if view === 'split'}
            <SplitEditor
                involved={involvedParticipants}
                bind:mode={splitMode}
                bind:values={splitValues}
                amount={amountValue}
                {currency}
                {weights}
            />
            {@render done(!splitCheck.valid)}
        {:else if view === 'date'}
            <Calendar bind:value={date} label={$t('expense.form.date_label')} onselect={closeView} />
        {:else if view === 'repeat'}
            <ListGroup>
                <div role="radiogroup" aria-label={$t('expense.repeat.label')} tabindex="-1" onkeydown={moveInRadios} class="divide-y divide-border">
                    {#each REPEAT_CHOICES as every (every)}
                        <ListRow
                            role="radio"
                            aria-checked={repeatEvery === every}
                            tabindex={repeatEvery === every ? 0 : -1}
                            title={$t(every ? `expense.repeat.${every}` : 'expense.repeat.never')}
                            onclick={() => chooseRepeat(every)}
                        >
                            {#snippet trailing()}
                                {#if repeatEvery === every}
                                    <Check class="h-5 w-5 shrink-0 text-primary" />
                                {/if}
                            {/snippet}
                        </ListRow>
                    {/each}
                </div>
            </ListGroup>
            <p class="mt-3 px-1 text-sm text-muted-foreground">{$t('expense.repeat.hint')}</p>
        {:else if view === 'note'}
            <div class="space-y-3">
                <label for="expense-notes" class="sr-only">{$t('expense.note.label')}</label>
                <textarea
                    id="expense-notes"
                    bind:value={notes}
                    {@attach focused}
                    maxlength={NOTES_MAX_LENGTH}
                    rows="5"
                    placeholder={$t('expense.note.placeholder')}
                    class="w-full resize-none rounded-control border border-input bg-card px-3 py-2.5 text-base placeholder:text-muted-foreground"
                ></textarea>
                {@render done()}
            </div>
        {/if}
{/snippet}

<!-- Editing, the sheet is first the expense to read: its save button
     shows once something changed. On computers, an expense open is a panel
     beside the list; a new one (or a copy) a window over the page. -->
<Modal isOpen onClose={inPanel ? closeView : onClose} variant="sheet" panel={!!initialData} label={title} class={twoColumns ? 'wide:min-h-[min(40rem,90dvh)] wide:max-w-3xl' : ''} footer={(view === 'main' || twoColumns) && (!initialData || isDirty) ? saveFooter : undefined}>
    {#snippet header()}
        <div class="@container flex items-center gap-1">
            {#if view !== 'main' && !twoColumns}
                <button
                    type="button"
                    onclick={closeView}
                    {@attach focused}
                    class="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-primary transition-colors hover:bg-primary-soft"
                    aria-label={$t('common.back')}
                    title={$t('common.back')}
                >
                    <ChevronLeft class="h-5 w-5" />
                </button>
            {/if}
            <h2 class="min-w-0 flex-1 truncate text-xl font-bold {inPanel ? 'min-h-11 content-center' : ''}">{twoColumns ? $t('expense.add.short') : viewTitle}</h2>
            {#if view === 'main' || twoColumns}
                {#if showScanButton}
                    <ReceiptScanner onPick={scan} busy={!!scanning} disabled={isLoading || offlineStore.isOffline} />
                {/if}
            {/if}
            <!-- Not over a setting: closing would leave the whole form. -->
            {#if !inPanel}
            <button
                type="button"
                onclick={onClose}
                class="-mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={$t('common.close')}
                title={$t('common.close')}
            >
                <X class="h-5 w-5" />
            </button>
            {/if}
        </div>
    {/snippet}

    <!-- The summary: kept (hidden) under a panel, so nothing typed is lost.
         In two columns, only its right column gives way to the panel. -->
    <div class={twoColumns ? 'grid grid-cols-2 items-start gap-8' : 'space-y-5'} hidden={view !== 'main' && !twoColumns}>
      <div class="space-y-5">
        <!-- What is recorded, first: the form shows what this type needs. -->
        <SegmentedControl options={kindOptions} value={kind} label={$t('activity.field.type')} onchange={chooseKind} fit />

        {#if scanError}
            <div class="flex items-start gap-3 rounded-control bg-destructive/10 p-3 text-destructive" role="alert" transition:slide={{ duration: 150 }}>
                <CircleAlert class="mt-0.5 h-5 w-5 shrink-0" />
                <div class="min-w-0 flex-1 text-sm">
                    <p class="font-semibold">{$t('expense.form.scan_error')}</p>
                    <p class="text-foreground/80">{scanError}{#if failedScan && newPhotos.includes(failedScan)}{` ${$t('expense.form.scan_kept')}`}{/if}</p>
                </div>
                {#if failedScan}
                    {@const photo = failedScan}
                    <Button variant="ghost" size="sm" class="-my-1 shrink-0 text-destructive hover:bg-destructive/10" onclick={() => scan(photo)} disabled={offlineStore.isOffline}>
                        {$t('common.retry')}
                    </Button>
                {/if}
                <button type="button" onclick={() => scanError = ""} class="-m-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-control hover:bg-destructive/10" aria-label={$t('common.close')}>
                    <X class="h-4 w-4" />
                </button>
            </div>
        {/if}

        {#if scanApplied}
            <div class="flex items-center gap-3 rounded-control bg-primary-soft p-3 text-primary-soft-foreground" role="status" transition:slide={{ duration: 150 }}>
                <CircleCheck class="h-5 w-5 shrink-0" />
                <div class="min-w-0 flex-1 text-sm">
                    <p class="font-semibold">{$t('expense.form.scan_filled')}</p>
                    <p class="text-foreground/80">
                        {scanApplied.suggestedFrom
                            ? $t('expense.form.scan_suggested', { name: scanApplied.suggestedFrom })
                            : $t('expense.form.scan_check')}
                    </p>
                </div>
                <Button variant="ghost" size="sm" class="shrink-0 text-primary hover:bg-primary/10" onclick={undoScan}>
                    {$t('common.undo')}
                </Button>
            </div>
        {/if}

        <!-- Opened to read a receipt: one tap to the camera (a browser opens
             it only from a tap), until the form is filled one way or another. -->
        {#if scanFirst && showScanButton && !scanApplied && !scanning && !amount && !description}
            <div transition:slide={{ duration: 150 }}>
                <ReceiptScanner variant="action" onPick={scan} disabled={offlineStore.isOffline} />
            </div>
        {/if}

        <!-- Amount first, big -->
        <AmountInput
            id="amount"
            label={$t('expense.form.amount_label')}
            bind:value={amount}
            bind:ref={amountInput}
            highlighted={filled.amount}
            describedby={missing && !isOfflineEdit ? 'save-missing' : undefined}
            oninput={() => filled.amount = false}
            onenter={amountEntered}
        >
            {#snippet below()}
                <CurrencySelect size="sm" bind:value={currency} />
                {#if filled.amount}
                    <Badge><Sparkles class="h-3 w-3" />{$t('expense.form.scan_tag')}</Badge>
                {/if}
            {/snippet}
        </AmountInput>

        {#if !isReimbursement}
        <div class="flex gap-2">
            <label for="description" class="sr-only">{$t('expense.form.desc_label')}</label>
            <EmojiInput bind:value={icon} />
            <Input
                id="description"
                aria-describedby={missing && !isOfflineEdit ? 'save-missing' : undefined}
                bind:value={description}
                bind:ref={descriptionInput}
                oninput={() => filled.description = false}
                onkeydown={saveOnEnter}
                enterkeyhint="done"
                placeholder={isIncome ? $t('expense.form.income_desc_placeholder') : $t('expense.form.desc_placeholder')}
                class={filled.description ? 'border-primary ring-2 ring-primary/40' : ''}
            />
        </div>
        {/if}
      </div>

      {#if twoColumns && view !== 'main'}
        <div class="space-y-4">
            <div class="flex items-center gap-1">
                <button
                    type="button"
                    onclick={closeView}
                    {@attach focused}
                    class="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-primary transition-colors hover:bg-primary-soft"
                    aria-label={$t('common.back')}
                    title={$t('common.back')}
                >
                    <ChevronLeft class="h-5 w-5" />
                </button>
                <h3 class="min-w-0 flex-1 truncate text-base font-semibold">{viewTitle}</h3>
            </div>
            {@render setting()}
        </div>
      {/if}
      <div class="space-y-5" hidden={view !== 'main'}>
        <!-- Who: each line opens its panel. -->
        <ListGroup>
            <SummaryRow id="setting-payer" label={payerLabel} invalid={!payerParticipant} changed={changed?.payer} onclick={() => openView('payer')}>
                {#snippet lead()}
                    {#if payerParticipant}
                        <Avatar name={payerParticipant.name} record={payerParticipant} class="h-8 w-8 shrink-0 text-[0.6875rem]" />
                    {:else}
                        <IconTile size="sm" tone="danger"><UserRound /></IconTile>
                    {/if}
                {/snippet}
                {#if payerParticipant}
                    <span class="truncate">{payerParticipant.name}</span>
                    {#if payerParticipant.id === myId}
                        <Badge>{$t('common.you')}</Badge>
                    {/if}
                {:else}
                    {$t('expense.form.choose')}
                {/if}
            </SummaryRow>
            {#if isReimbursement}
                <SummaryRow id="setting-to" label={$t('expense.form.to_label')} invalid={!toParticipant} onclick={() => openView('to')}>
                    {#snippet lead()}
                        {#if toParticipant}
                            <Avatar name={toParticipant.name} record={toParticipant} class="h-8 w-8 shrink-0 text-[0.6875rem]" />
                        {:else}
                            <IconTile size="sm" tone="danger"><UserRound /></IconTile>
                        {/if}
                    {/snippet}
                    {#if toParticipant}
                        <span class="truncate">{toParticipant.name}</span>
                        {#if toParticipant.id === myId}
                            <Badge>{$t('common.you')}</Badge>
                        {/if}
                    {:else}
                        {$t('expense.form.choose')}
                    {/if}
                </SummaryRow>
            {:else}
            <SummaryRow id="setting-involved" label={$t('expense.form.for_whom_label')} invalid={involved.length === 0} changed={changed?.involved} onclick={() => openView('involved')}>
                {#snippet lead()}
                    {#if involvedParticipants.length > 0}
                        <span class="flex shrink-0 -space-x-2.5">
                            {#each involvedParticipants.slice(0, 3) as p (p.id)}
                                <Avatar name={p.name} record={p} class="h-8 w-8 text-[0.6875rem] ring-2 ring-card" />
                            {/each}
                        </span>
                    {:else}
                        <IconTile size="sm" tone="danger"><UserRound /></IconTile>
                    {/if}
                {/snippet}
                <span class="truncate">{involvedSummary}</span>
            </SummaryRow>
            {#if involved.length > 0}
                <SummaryRow id="setting-split" label={$t('expense.split.label')} icon={Split} invalid={!splitCheck.valid} changed={changed?.split} onclick={() => openView('split')}>
                    <span class="truncate">{splitSummary}</span>
                </SummaryRow>
            {/if}
            {/if}
        </ListGroup>

        {#if suggestedTx}
            <!-- A payment suggested between the two: its amount, in one tap. -->
            {@const amountDue = formatAmount(suggestedTx.amount, suggestedTx.currency, $locale)}
            <div class="space-y-2 rounded-card bg-primary-soft p-4" data-testid="suggested-reimbursement">
                <p class="text-sm">
                    {$t('expense.reimbursement.suggested', {
                        from: payerParticipant?.id === myId ? $t('common.you') : payerParticipant?.name ?? '',
                        to: participants.find((p) => p.id === suggestedTx.to)?.name ?? '',
                        amount: amountDue,
                    })}
                </p>
                {#if amountValue !== suggestedTx.amount || currency !== suggestedTx.currency || to !== suggestedTx.to}
                    <Button size="sm" variant="outline" onclick={useSuggested}>{$t('expense.reimbursement.use', { amount: amountDue })}</Button>
                {/if}
            </div>
        {/if}

        <ListGroup>
            <SummaryRow id="setting-date" label={$t('expense.form.date_label')} icon={CalendarIcon} changed={changed?.date} onclick={() => openView('date')}>
                <span class="block truncate first-letter:uppercase" data-testid="expense-date">{dateSummary}</span>
            </SummaryRow>
            {#if !isReimbursement}
                <PhotoManager
                    bind:newPhotos
                    bind:existingPhotos
                    bind:photosToDelete
                    record={initialData}
                    changed={changed?.photos}
                />
            {/if}
            {#if canRepeat && !repeatedLater}
                <SummaryRow id="setting-repeat" label={$t('expense.repeat.label')} icon={Repeat} changed={changed?.repeat} onclick={() => openView('repeat')}>
                    <span class="truncate">{repeatSummary}</span>
                </SummaryRow>
            {/if}
            <SummaryRow id="setting-note" label={$t('expense.note.label')} icon={StickyNote} changed={changed?.notes} onclick={() => openView('note')}>
                {#if notes.trim()}
                    <span class="truncate">{notes.trim().split('\n')[0]}</span>
                {:else}
                    <span class="truncate font-normal text-muted-foreground">{$t('expense.note.none')}</span>
                {/if}
            </SummaryRow>
        </ListGroup>

        {#if afterLine}
            <p class="px-1 text-sm text-muted-foreground" aria-live="polite">{afterLine}</p>
        {/if}

        {#if onDuplicate || onDelete}
            <!-- Rarer than reading or changing: last, away from the close button. -->
            <div class="grid grid-cols-2 gap-2">
                {#if onDuplicate}
                    <Button variant="outline" onclick={onDuplicate} class={onDelete ? '' : 'col-span-2'}>
                        <Copy />
                        {$t('expense.list.duplicate')}
                    </Button>
                {/if}
                {#if onDelete}
                    <Button variant="ghost-destructive" onclick={onDelete} class={onDuplicate ? '' : 'col-span-2'}>
                        <Trash2 />
                        {$t('common.delete')}
                    </Button>
                {/if}
            </div>
        {/if}
      </div>
    </div>

    <!-- The panel open: one setting, changed over the summary. -->
    {#if view !== 'main' && !twoColumns}
        <div {@attach scrolledToTop}>
            {@render setting()}
        </div>
    {/if}


    <!-- Reading a receipt: the photo, full screen, until the result comes back. -->
    {#if scanning}
        <div class="fixed inset-0 z-popover flex flex-col items-center justify-center gap-6 bg-background/95 p-6 backdrop-blur-sm" role="status" aria-live="polite">
            <div class="relative max-h-[50dvh] max-w-xs overflow-hidden rounded-card border shadow-xl">
                <img src={scanning.url} alt="" class="max-h-[50dvh] w-full object-contain" />
                <span class="animate-scan-line absolute inset-x-0 h-0.5 bg-primary shadow-[0_0_12px_2px] shadow-primary/60" aria-hidden="true"></span>
            </div>
            <div class="space-y-1 text-center">
                <p class="text-lg font-bold">{$t('expense.form.scanning')}</p>
                <p class="text-sm text-muted-foreground">{$t('expense.form.scanning_desc')}</p>
            </div>
            <Button variant="secondary" onclick={cancelScan}>{$t('common.cancel')}</Button>
        </div>
    {/if}
</Modal>

<script lang="ts">
  import { Check, ChevronRight, Plus, Send } from "@lucide/svelte";
  import { t } from '#lib/i18n.js';
  import { getActiveKimpayContext } from '#lib/stores/activeKimpay.svelte.js';
  import { offlineStore } from '#lib/stores/offline.svelte.js';
  import { modals } from '#lib/stores/modals.svelte.js';
  import { profileMenu } from '#lib/stores/profileMenu.svelte.js';
  import { toasts } from '#lib/stores/toasts.svelte.js';
  import { getErrorMessage } from '#lib/utils/errors.js';
  import { defaultSharesOf, hasJoined, pasteNames, personalInviteLink, splitNames } from '#lib/utils/members.js';
  import { findSimilarName } from '#lib/utils/names.js';
  import { NAME_MAX_LENGTH } from '#lib/constants.js';
  import { DEFAULT_CURRENCY } from '#lib/services/currency.js';
  import type { Transaction } from '#lib/balance.js';
  import type { Participant } from '#lib/types.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import Avatar from '#lib/components/ui/Avatar.svelte';
  import FieldError from '#lib/components/ui/FieldError.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import ListGroup from '#lib/components/ui/ListGroup.svelte';
  import ListSkeleton from '#lib/components/ui/ListSkeleton.svelte';
  import SectionLabel from '#lib/components/ui/SectionLabel.svelte';
  import GroupLinkCard from '#lib/components/members/GroupLinkCard.svelte';
  import InviteSheet from '#lib/components/members/InviteSheet.svelte';
  import MemberSheet from '#lib/components/members/MemberSheet.svelte';
  import { recordPayment } from '#lib/components/balance/paidBack.svelte.js';
  import SettleSheet from '#lib/components/balance/SettleSheet.svelte';
  import { layout } from '#lib/stores/layout.svelte.js';

  const ctx = getActiveKimpayContext();
  let activeKimpay = $derived(ctx.value);

  let kimpay = $derived(activeKimpay?.kimpay);
  let participants = $derived(activeKimpay?.participants || []);
  let currentParticipantId = $derived(activeKimpay?.myParticipantId ?? null);
  let isLoading = $derived(activeKimpay?.loading ?? true);

  // The link opening the group (this page's URL, without the tab).
  let inviteLink = $derived(activeKimpay?.id ? `${window.location.origin}/k/${activeKimpay.id}` : '');
  // The group's link, or a member's own (their name suggested on arrival).
  // Kept while the sheet closes.
  let isInviteOpen = $state(false);
  let invitee = $state<Participant | null>(null);
  let invitedLink = $derived(invitee ? personalInviteLink(inviteLink, invitee.id) : inviteLink);

  function invite(participant: Participant | null) {
      invitee = participant;
      isInviteOpen = true;
  }

  // Who takes part first, then the names not here yet, then those who left
  // (in the order they were added).
  let rows = $derived(
      participants
          .map((p) => ({ p, joined: hasJoined(p, currentParticipantId) }))
          .sort((a, b) => rank(a) - rank(b))
  );
  function rank(row: { p: Participant; joined: boolean }): number {
      if (row.p.inactive) return 2;
      return row.joined ? 0 : 1;
  }
  let joinedCount = $derived(rows.filter((r) => r.joined).length);

  // Someone who paid or shares an expense cannot be removed: no delete
  // button for them (instead of a refusal after the tap).
  let usedIds = $derived.by(() => {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      const ids = new Set<string>();
      for (const e of activeKimpay?.expenses ?? []) {
          ids.add(e.payer);
          e.involved?.forEach((id) => ids.add(id));
      }
      return ids;
  });

  // One name, or several at once ("Léa, Tom").
  let newNames = $state("");
  let addError = $state("");
  // Someone of that name is there already: said, never refused (two people
  // may share a first name).
  let alreadyHere = $derived([
      ...new Set(splitNames(newNames).flatMap((name) => findSimilarName(name, participants)?.name ?? [])),
  ]);

  // The member whose sheet is open.
  let openedId = $state<string | null>(null);
  let opened = $derived(participants.find((p) => p.id === openedId) ?? null);
  let memberSheet = $state<MemberSheet>();

  // Beside the list (computers), another member takes the place of the one
  // open: asked first if their name is being changed.
  function openMember(id: string) {
      if (id === openedId || !memberSheet) openedId = id;
      else memberSheet.leave(() => (openedId = id));
  }

  // Shown at once (optimistic): the field is free for the next names right
  // away, and gets back those that could not be added.
  async function handleAddParticipants() {
      const names = splitNames(newNames);
      if (names.length === 0) return;
      const tooLong = names.find((name) => name.length > NAME_MAX_LENGTH);
      if (tooLong) {
          addError = $t('members.name_too_long', { name: tooLong, max: String(NAME_MAX_LENGTH) });
          return;
      }
      newNames = "";
      addError = "";

      // One after the other: they keep the order they were typed in.
      const added: Participant[] = [];
      const failed: string[] = [];
      let failure: unknown;
      for (const name of names) {
          try {
              added.push(await activeKimpay.addParticipant(name));
          } catch (e) {
              console.error(e);
              failed.push(name);
              failure = e;
          }
      }

      const member = added[0];
      if (added.length > 1) {
          toasts.success($t('members.added_many', { count: String(added.length) }));
      } else if (member) {
          const message = $t('members.added', { name: member.name });
          // Next step: sending them their own link (known by the server once online).
          if (offlineStore.isOffline) toasts.success(message);
          else toasts.add(message, 'success', 7000, { label: $t('members.send_link'), run: () => invite(member) });
      }
      if (failed.length > 0) {
          if (!newNames) newNames = failed.join(', ');
          toasts.error(getErrorMessage(failure, $t));
      }
  }

  function handleDeleteParticipant(participant: Participant) {
      modals.confirm({
          title: $t('modal.delete_participant.title', { name: participant.name }),
          description: $t('modal.delete_participant.confirm'),
          confirmText: $t('common.delete'),
          variant: 'destructive',
          onConfirm: async () => {
              await activeKimpay.deleteParticipant(participant.id);
              toasts.success($t('members.removed', { name: participant.name }));
          }
      });
  }

  // A payment between me and a member, recorded from their sheet.
  let settling = $state<Transaction | null>(null);
  let kimpayCurrency = $derived(kimpay?.currency || DEFAULT_CURRENCY);

  function label(id: string): string {
      return id === currentParticipantId ? $t('common.you_in_sentence') : activeKimpay?.participantsById.get(id)?.name || $t('common.unknown');
  }

  function openSettle(tx: Transaction) {
      openedId = null;
      settling = tx;
  }
</script>

<!-- Computers: as wide as the expense list. -->
<div class="mx-auto w-full max-w-2xl space-y-6 px-4 py-4 lg:max-w-5xl">
    <h1 class="sr-only">{$t('nav.members')}</h1>

    {#if inviteLink}
        <GroupLinkCard link={inviteLink} groupName={kimpay?.name ?? 'Kimpay'} onOpen={() => invite(null)} />
    {/if}

    <section class="space-y-2 animate-slide-up">
        <SectionLabel
            title={[
                $t('members.count', { count: String(participants.length) }),
                ...(joinedCount < participants.length ? [$t('members.joined_count', { count: String(joinedCount) })] : []),
            ].join(' · ')}
        />
        {#if isLoading && participants.length === 0}
            <ListSkeleton count={2} />
        {:else}
            <ListGroup>
                {#each rows as { p, joined } (p.id)}
                    {@const isMe = currentParticipantId === p.id}
                    {@const shares = defaultSharesOf(p)}
                    {@const canInvite = !joined && !p.inactive}
                    <!-- People only: the balances are in the Balance tab. -->
                    <div
                        class="flex min-h-14 items-center overflow-hidden first:rounded-t-[inherit] last:rounded-b-[inherit] {canInvite ? 'pr-4' : ''}"
                        data-participant-id={p.id}
                        data-is-me={isMe}
                        data-joined={joined}
                    >
                        <button
                            type="button"
                            onclick={() => openMember(p.id)}
                            aria-current={layout.wide && openedId === p.id ? 'true' : undefined}
                            class="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2 pl-4 text-left transition-colors duration-150 hover:bg-muted/60 focus-ring-inset wide:aria-[current]:bg-primary-soft/60 {canInvite ? 'rounded-r-control pr-2' : 'pr-4'}"
                        >
                            <Avatar name={p.name} record={p} class="h-9 w-9 shrink-0 text-xs {p.inactive ? 'opacity-50' : ''}" />
                            <span class="min-w-0 flex-1">
                                <span class="flex items-center gap-2">
                                    <span class="truncate text-base font-medium {p.inactive ? 'text-muted-foreground' : ''}">{p.name}</span>
                                    {#if isMe}
                                        <Badge>{$t('common.you')}</Badge>
                                    {/if}
                                </span>
                                {#if p.inactive || !isMe || shares > 1}
                                    <span class="flex items-center gap-1.5 truncate text-sm text-muted-foreground">
                                        {#if p.inactive}
                                            <span>{$t('members.inactive')}</span>
                                        {:else if !isMe}
                                            {#if joined}
                                                <span class="flex items-center gap-1"><Check class="h-3.5 w-3.5" aria-hidden="true" />{$t('members.joined')}</span>
                                            {:else}
                                                <span>{$t('members.not_joined')}</span>
                                            {/if}
                                        {/if}
                                        {#if shares > 1}
                                            {#if p.inactive || !isMe}<span aria-hidden="true">·</span>{/if}
                                            <span class="font-medium text-foreground">{$t('members.shares', { count: String(shares) })}</span>
                                        {/if}
                                    </span>
                                {/if}
                            </span>
                            {#if !canInvite}
                                <ChevronRight class="h-4 w-4 shrink-0 text-muted-foreground" />
                            {/if}
                        </button>
                        {#if canInvite}
                            <Button size="sm" variant="soft" class="shrink-0" onclick={() => invite(p)} aria-label={$t('members.their_link_named', { name: p.name })}>
                                <Send />
                                {$t('members.their_link')}
                            </Button>
                        {/if}
                    </div>
                {/each}

                <!-- Offline too: kept here, sent when back online. -->
                <div class="space-y-2 px-4 py-3">
                    <div class="flex items-center gap-2">
                        <Input
                            placeholder={$t('members.names_example')}
                            aria-label={$t('settings.participants.placeholder')}
                            aria-invalid={!!addError}
                            aria-describedby={addError ? 'add-member-error' : undefined}
                            bind:value={newNames}
                            oninput={() => (addError = '')}
                            onpaste={pasteNames}
                            onkeydown={(e) => e.key === 'Enter' && handleAddParticipants()}
                        />
                        <Button size="icon" class="shrink-0" onclick={handleAddParticipants} disabled={!newNames.trim()} aria-label={$t('settings.participants.add')}>
                            <Plus />
                        </Button>
                    </div>
                    {#if alreadyHere.length > 0}
                        <p class="rounded-control bg-primary-soft px-3 py-2 text-sm" role="status">{$t('members.already_here', { names: alreadyHere.join(', ') })}</p>
                    {/if}
                    <FieldError id="add-member-error" message={addError} />
                </div>
            </ListGroup>
        {/if}
    </section>
</div>

{#if activeKimpay}
    <MemberSheet
        bind:this={memberSheet}
        participant={opened}
        {activeKimpay}
        used={!!opened && usedIds.has(opened.id)}
        onClose={() => openedId = null}
        onDelete={handleDeleteParticipant}
        onOpenProfile={() => profileMenu.open()}
        onInvite={(p) => { openedId = null; invite(p); }}
        onSettle={openSettle}
    />
{/if}

<InviteSheet
    isOpen={isInviteOpen}
    onClose={() => isInviteOpen = false}
    link={invitedLink}
    groupName={kimpay?.name ?? 'Kimpay'}
    name={invitee?.name}
/>

<SettleSheet
    tx={settling}
    from={settling ? label(settling.from) : ''}
    to={settling ? label(settling.to) : ''}
    displayCurrency={kimpayCurrency}
    exchangeRates={activeKimpay?.exchangeRates ?? {}}
    onClose={() => settling = null}
    onConfirm={async (amount, date) => {
        try {
            await recordPayment(activeKimpay, settling!, amount, date);
        } catch (e) {
            console.error("Failed to record the reimbursement", e);
            toasts.error(getErrorMessage(e, $t));
            throw e;
        }
    }}
/>

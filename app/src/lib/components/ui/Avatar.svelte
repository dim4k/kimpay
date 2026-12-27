<script lang="ts">
  import { cn } from "#lib/utils/index.js";
  import { pb } from "#lib/pocketbase.js";
  import { activeKimpayGlobal } from "#lib/stores/activeKimpayGlobal.svelte.js";
  import { AVATAR_GRADIENTS, nameColor, nameInitials } from "#lib/utils/avatar.js";

  interface Props {
    name: string;
    /** Explicit image URL (takes precedence over `record`) */
    src?: string | null;
    /** A PocketBase record with an `avatar` file field (participant, user) */
    record?: { id: string; avatar?: string } | null | undefined;
    class?: string;
  }

  // PocketBase always has this size: twice the largest avatar of the lists is
  // enough, and the photo itself may weigh several MB.
  const THUMB = '100x100';

  let { name, src = null, record = null, class: className = "" }: Props = $props();

  let imageUrl = $derived(src ?? (record?.avatar ? pb.files.getURL(record, record.avatar, { thumb: THUMB }) : null));
  // A member of the open group: initials and color told apart from the
  // others' (see groupAvatarLooks). Anyone else: from the name alone.
  let look = $derived(
    (record && activeKimpayGlobal.instance?.avatarLooks.get(record.id)) ||
      { initials: name ? nameInitials(name) : "?", color: nameColor(name || "") }
  );
  // One character may be several code units (an emoji).
  let letters = $derived(Array.from(look.initials));
</script>

<!-- Under 28px, there is room for one letter to be read, not for two. -->
<div class={cn("@container rounded-full flex items-center justify-center text-white font-bold overflow-hidden", !imageUrl && `bg-linear-to-br ${AVATAR_GRADIENTS[look.color]}`, className)} aria-hidden="true">
  {#if imageUrl}
    <img src={imageUrl} alt="" class="w-full h-full object-cover" />
  {:else}
    <span class="@max-[1.75rem]:text-[0.6875rem]">{letters[0]}<span class="@max-[1.75rem]:hidden">{letters.slice(1).join('')}</span></span>
  {/if}
</div>

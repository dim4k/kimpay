<script lang="ts">
  import { Mail } from "@lucide/svelte";
  import { t } from '#lib/i18n.js';
  import BaseInfoModal from './BaseInfoModal.svelte';

  let { isOpen = false, onClose }: { isOpen?: boolean; onClose: () => void } = $props();
</script>

<BaseInfoModal
    {isOpen}
    {onClose}
    title={$t('email_help.modal.title')}
    description={$t('email_help.modal.desc')}
    icon={Mail}
    dismissible
/>

<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { STORAGE_KEYS } from '#lib/constants.js';
  import { storageService } from '#lib/services/storage.js';
  import { prefs } from '#lib/utils/prefs.js';
  import { pendingReceipt } from '#lib/stores/pendingReceipt.js';
  import { takeSharedReceipt } from '#lib/sharedReceipt.js';

  // The app icon's shortcuts (see static/manifest.json): "add" or "scan" an
  // expense in the group opened last on this device, still saved here.
  // Without one, the groups. "scan" is also where a photo shared to the app
  // arrives: the form reads it as it opens (in the group picked, if none was
  // open yet).
  onMount(async () => {
      const scan = page.params.action === 'scan';
      const shared = scan ? await takeSharedReceipt() : null;
      if (shared) pendingReceipt.set(shared);

      const id = prefs.get(STORAGE_KEYS.LAST_GROUP);
      const saved = id ? (await storageService.getRecentKimpayIds()).includes(id) : false;
      if (!id || !saved) {
          await goto('/', { replace: true });
          return;
      }
      await goto(`/k/${id}/add${scan && !shared ? '?scan' : ''}`, { replace: true });
  });
</script>

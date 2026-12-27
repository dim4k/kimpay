<script lang="ts">
    import { Camera, Plus, X } from "@lucide/svelte";
    import { onDestroy } from 'svelte';
    import { pb } from '#lib/pocketbase.js';
    import { t } from '#lib/i18n.js';
    import { offlineStore } from '#lib/stores/offline.svelte.js';
    import { lighterPhoto } from '#lib/services/ocr.js';
    import { toasts } from '#lib/stores/toasts.svelte.js';
    import ListRow from '#lib/components/ui/ListRow.svelte';
    import type { RecordModel } from 'pocketbase';

    interface Props {
        /** Photos to upload with the expense (a scanned receipt is one of them) */
        newPhotos?: File[];
        /** Existing photo filenames (for edit mode) */
        existingPhotos?: string[];
        /** Existing photos removed by the user, deleted on save */
        photosToDelete?: string[];
        /** PocketBase record for getting existing photo URLs */
        record?: RecordModel | null;
        /** Whether to disable the input (e.g., when offline) */
        disabled?: boolean;
        /** An expense edited: photos added or removed, not saved yet */
        changed?: boolean | undefined;
    }

    let {
        newPhotos = $bindable([]),
        existingPhotos = $bindable([]),
        photosToDelete = $bindable([]),
        record = null,
        disabled = false,
        changed = false
    }: Props = $props();

    /** Of the server (field `photos` of the expenses) */
    const MAX_PHOTOS = 20;
    /** Above this, a photo is redrawn smaller before it is sent */
    const MAX_KB = 1024;

    let fileInput: HTMLInputElement;

    // One preview URL per new file, kept as long as the file is in the list.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const previewUrls = new Map<File, string>();
    function previewOf(file: File): string {
        let url = previewUrls.get(file);
        if (!url) {
            url = URL.createObjectURL(file);
            previewUrls.set(file, url);
        }
        return url;
    }

    $effect(() => {
        for (const [file, url] of previewUrls) {
            if (!newPhotos.includes(file)) {
                URL.revokeObjectURL(url);
                previewUrls.delete(file);
            }
        }
    });

    onDestroy(() => {
        previewUrls.forEach((url) => URL.revokeObjectURL(url));
    });

    function handleFileSelect(e: Event) {
        const target = e.target as HTMLInputElement;
        const picked = Array.from(target.files ?? []);
        target.value = "";
        const files = picked.slice(0, Math.max(0, MAX_PHOTOS - count));
        if (files.length < picked.length) toasts.warning($t('photos.max', { max: String(MAX_PHOTOS) }));
        newPhotos = [...newPhotos, ...files];
        files.forEach(shrink);
    }

    /**
     * Shown at once as picked, then replaced by its smaller version: saved
     * meanwhile, or in a format the browser cannot draw, it goes as it is.
     */
    async function shrink(file: File) {
        const small = await lighterPhoto(file, MAX_KB);
        if (small === file || !newPhotos.includes(file)) return;
        // Same preview: nothing moves on screen.
        const url = previewUrls.get(file);
        if (url) {
            previewUrls.set(small, url);
            previewUrls.delete(file);
        }
        newPhotos = newPhotos.map((f) => (f === file ? small : f));
    }

    function removeNewPhoto(file: File) {
        newPhotos = newPhotos.filter((f) => f !== file);
    }

    function removeExistingPhoto(filename: string) {
        existingPhotos = existingPhotos.filter(p => p !== filename);
        photosToDelete = [...photosToDelete, filename];
    }

    function getExistingPhotoUrl(filename: string) {
        if (!record?.id || !record?.collectionId) return "";
        return pb.files.getURL(record, filename, { thumb: '200x200' });
    }

    const isDisabled = $derived(disabled || offlineStore.isOffline);
    const count = $derived(existingPhotos.length + newPhotos.length);
</script>

{#snippet thumbnail(src: string, alt: string, index: number, onremove: () => void)}
    <div class="relative h-20 w-20 shrink-0 overflow-hidden rounded-control border">
        <img {src} {alt} class="h-full w-full object-cover" />
        <button
            type="button"
            onclick={onremove}
            class="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white transition-colors after:absolute after:-inset-2.5 hover:bg-destructive"
            aria-label="{$t('photos.remove')}: {$t('gallery.photo_alt', { current: String(index + 1), total: String(count) })}"
        >
            <X class="h-3.5 w-3.5" />
        </button>
    </div>
{/snippet}

<!-- A row of a ListGroup: add button, then the thumbnails. -->
<div class="first:rounded-t-[inherit] last:rounded-b-[inherit]">
    <ListRow
        icon={Camera}
        title={isDisabled
            ? $t('expense.form.photos_disabled_offline')
            : count > 0
              ? $t('expense.form.photos_count', { count: String(count) })
              : $t('expense.form.add_photos')}
        onclick={() => fileInput.click()}
        disabled={isDisabled}
        class="rounded-[inherit]"
    >
        {#snippet overline()}
            <span class="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                <span class="truncate">{$t('expense.form.photos_label')}</span>
                {#if changed}
                    <span class="flex shrink-0 items-center gap-1 font-medium text-primary" data-testid="changed">
                        <span class="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true"></span>
                        {$t('expense.form.changed')}
                    </span>
                {/if}
            </span>
        {/snippet}
        <!-- Adds right away (the file picker), no panel behind: not a chevron. -->
        {#snippet trailing()}<Plus class="h-4 w-4 shrink-0 text-muted-foreground" />{/snippet}
    </ListRow>

    {#if count > 0}
        <div class="flex gap-2 overflow-x-auto px-4 pb-3">
            {#each existingPhotos as filename, i (filename)}
                {@render thumbnail(getExistingPhotoUrl(filename), $t('photos.attachment_alt'), i, () => removeExistingPhoto(filename))}
            {/each}
            {#each newPhotos as file, i (file)}
                {@render thumbnail(previewOf(file), $t('photos.new_alt'), existingPhotos.length + i, () => removeNewPhoto(file))}
            {/each}
        </div>
    {/if}

    <input
        type="file"
        accept="image/*"
        multiple
        class="hidden"
        bind:this={fileInput}
        onchange={handleFileSelect}
    />
</div>

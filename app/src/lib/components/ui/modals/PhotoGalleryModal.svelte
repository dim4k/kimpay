<script lang="ts">
  import { ChevronLeft, ChevronRight, X } from "@lucide/svelte";
  import { fade } from '#lib/transitions.js';
  import { pb } from '#lib/pocketbase.js';
  import type { RecordModel } from 'pocketbase';
  import { untrack } from 'svelte';
  import Modal from './Modal.svelte';
  import { t } from '#lib/i18n.js';
  import type { GalleryOptions } from '#lib/stores/modals.svelte.js';

  let {
    isOpen = false,
    onClose,
    photos = [],
    record,
    start = 0,
  }: {
    isOpen?: boolean;
    onClose: () => void;
    photos?: string[];
    record: GalleryOptions["record"] | null;
    /** Index of the photo shown first */
    start?: number | undefined;
  } = $props();

  // Mounted for each opening: starts on the photo tapped.
  let currentIndex = $state(untrack(() => start ?? 0));

  function next() {
      if (currentIndex < photos.length - 1) currentIndex++;
  }

  function prev() {
      if (currentIndex > 0) currentIndex--;
  }

  function getUrl(filename: string) {
      if (!record) return "";
      return pb.files.getURL(record as unknown as RecordModel, filename);
  }

  // Zoomed with two fingers (the browser's own zoom): one finger then moves
  // the photo around instead of changing it.
  let isZoomed = $state(false);
  $effect(() => {
      const screen = window.visualViewport;
      if (!screen) return;
      const measure = () => (isZoomed = screen.scale > 1.01);
      measure();
      screen.addEventListener('resize', measure);
      return () => screen.removeEventListener('resize', measure);
  });

  // A swipe sideways goes to the next or previous photo. Not a second finger.
  let swipeFrom: number | null = null;

  function swipeStart(e: PointerEvent) {
      swipeFrom = e.isPrimary && !isZoomed ? e.clientX : null;
  }

  function swipeEnd(e: PointerEvent) {
      if (swipeFrom === null || isZoomed) return;
      const dx = e.clientX - swipeFrom;
      swipeFrom = null;
      if (Math.abs(dx) < 50) return;
      if (dx < 0) next();
      else prev();
  }

  function handleKeydown(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft') {
          e.preventDefault();
          prev();
      } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          next();
      }
  }
</script>

<svelte:window onkeydown={isOpen ? handleKeydown : undefined} />

<Modal 
    {isOpen} 
    onClose={onClose}
    label={$t('expense.form.photos_label')}
    class="w-full h-full max-w-[95vw] max-h-[85vh] overflow-visible bg-transparent shadow-none border-none p-0 flex items-center justify-center"
    backdropClass="bg-black/90 backdrop-blur-md"
>
    <!-- Close Button -->
    <button 
        class="fixed top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] p-3 bg-black/50 hover:bg-black/70 rounded-full text-white transition-colors z-popover backdrop-blur-xs"
        onclick={onClose}
        aria-label={$t('common.close')}
    >
        <X class="h-6 w-6" />
    </button>

    <!-- Main Image Container -->
    <div 
        class="relative w-full h-full flex items-center justify-center {isZoomed ? 'touch-manipulation' : 'touch-pan-y touch-pinch-zoom'}"
        role="presentation"
        onpointerdown={swipeStart}
        onpointerup={swipeEnd}
        onpointercancel={() => (swipeFrom = null)}
    >
        {#key currentIndex}
            <img 
                src={getUrl(photos[currentIndex] ?? "")} 
                alt={$t('gallery.photo_alt', { current: String(currentIndex + 1), total: String(photos.length) })} 
                class="max-w-full max-h-full object-contain rounded-control shadow-2xl"
                transition:fade={{ duration: 200 }}
            />
        {/key}
        
        {#if photos.length > 1}
            <!-- Both always there, so that the one just used keeps the focus
                 at the first and last photo. -->
            <button
                class="absolute left-2 wide:left-4 top-1/2 -translate-y-1/2 p-3 bg-black/50 hover:bg-black/70 aria-disabled:cursor-default aria-disabled:bg-black/50 aria-disabled:text-white/40 rounded-full text-white transition-colors z-raised backdrop-blur-xs"
                onclick={(e) => { e.stopPropagation(); prev(); }}
                aria-label={$t('gallery.previous')}
                aria-disabled={currentIndex === 0}
            >
                <ChevronLeft class="h-8 w-8" />
            </button>
            <button
                class="absolute right-2 wide:right-4 top-1/2 -translate-y-1/2 p-3 bg-black/50 hover:bg-black/70 aria-disabled:cursor-default aria-disabled:bg-black/50 aria-disabled:text-white/40 rounded-full text-white transition-colors z-raised backdrop-blur-xs"
                onclick={(e) => { e.stopPropagation(); next(); }}
                aria-label={$t('gallery.next')}
                aria-disabled={currentIndex === photos.length - 1}
            >
                <ChevronRight class="h-8 w-8" />
            </button>
        {/if}
    </div>

    <!-- Indicators -->
    {#if photos.length > 1}
        <div class="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-0 right-0 flex justify-center z-popover">
            {#each photos as _, i (i)}
                <!-- A small dot in a target big enough for a finger. -->
                <button 
                    type="button"
                    class="group flex h-8 w-8 items-center justify-center"
                    onclick={(e) => { e.stopPropagation(); currentIndex = i; }}
                    aria-label={$t('gallery.go_to', { n: String(i + 1) })}
                    aria-current={i === currentIndex ? 'true' : undefined}
                >
                    <span class="h-2.5 w-2.5 rounded-full transition-colors {i === currentIndex ? 'bg-white' : 'bg-white/40 group-hover:bg-white/60'}"></span>
                </button>
            {/each}
        </div>
    {/if}
</Modal>


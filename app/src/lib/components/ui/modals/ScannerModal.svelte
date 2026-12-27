<script lang="ts">
  import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
  import { onDestroy, untrack } from "svelte";
  import { X, LoaderCircle } from "@lucide/svelte";
  import { t } from '#lib/i18n.js';
  import Modal from './Modal.svelte';

  let { isOpen = false, onScan, onClose }: { 
      isOpen: boolean, 
      onScan: (decodedText: string) => void, 
      onClose: () => void 
  } = $props();

  let scannerId = "reader";
  let html5QrCode: Html5Qrcode | null = null;
  let isScanning = $state(false);
  let errorMsg = $state<string | null>(null);
  // Closed while the camera was still starting (or being asked for).
  let destroyed = false;

  $effect(() => {
      // Opened or closed only: started again when it fails, its error would
      // blink (and be read out) without end.
      if (isOpen) untrack(startScanner);
      else untrack(stopScanner);
  });

  async function startScanner() {
      // Small delay to ensure DOM is ready
      await new Promise(r => setTimeout(r, 100));
      if (destroyed) return;
      
      try {
        if (!html5QrCode) {
            html5QrCode = new Html5Qrcode(scannerId, { 
                formatsToSupport: [ Html5QrcodeSupportedFormats.QR_CODE ],
                verbose: false
            });
        }
        
        isScanning = true;
        errorMsg = null;

        await html5QrCode.start(
            { facingMode: "environment" }, // Rear camera
            {
                fps: 10,
                qrbox: { width: 250, height: 250 },
                aspectRatio: 1.0,
            },
              (decodedText) => {
                  // Success
                  stopScanner().then(() => {
                        onScan(decodedText);
                  });
              },
              (_errorMessage) => {
                  // Scanning... ignore individual frame errors
              }
          );
          if (destroyed) await html5QrCode.stop();
      } catch (err) {
          console.error("Failed to start scanner", err);
          isScanning = false;
          // Handle specific errors
          const e = err as Error;
          if (e?.name === 'NotAllowedError') {
              errorMsg = $t('scanner.error_denied');
          } else if (e?.name === 'NotFoundError') {
              errorMsg = $t('scanner.error_no_camera');
          } else if (typeof err === 'string' && (err.includes('Is not defined') || err.includes('Secure Context'))) {
              errorMsg = $t('scanner.error_insecure');
          } else {
              errorMsg = $t('scanner.error_generic');
          }
      }
  }

  async function stopScanner() {
      if (html5QrCode && isScanning) {
          try {
              await html5QrCode.stop();
              isScanning = false;
          } catch (e) {
              console.warn("Failed to stop scanner", e);
          }
      }
  }

  function handleClose() {
      stopScanner().then(onClose);
  }

  onDestroy(() => {
      destroyed = true;
      stopScanner();
  });
</script>

<Modal 
    {isOpen} 
    onClose={handleClose}
    label={$t('join.scan_qr')}
    class="relative max-w-sm space-y-0 overflow-hidden rounded-card border border-white/10 bg-black p-0 shadow-2xl"
    backdropClass="bg-black/90 backdrop-blur-xs"
>
    <!-- Header -->
    <div class="absolute top-0 left-0 right-0 z-raised p-4 flex justify-between items-start bg-linear-to-b from-black/80 to-transparent">
        <h2 class="text-xl font-bold text-white drop-shadow-md">{$t('join.scan_qr')}</h2>
        <button onclick={handleClose} aria-label={$t('common.close')} class="flex h-11 w-11 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md transition-colors hover:bg-white/30">
            <X class="h-5 w-5" />
        </button>
    </div>

    <!-- Scanner Area -->
    <div class="relative aspect-3/4 bg-black">
        <div id={scannerId} class="w-full h-full object-cover"></div>
        
        {#if !isScanning && !errorMsg}
            <div class="absolute inset-0 flex items-center justify-center text-white/50">
                <LoaderCircle class="h-8 w-8 animate-spin" />
            </div>
        {/if}

        {#if errorMsg}
            <div role="alert" class="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-destructive bg-black/80">
                <p class="font-medium">{errorMsg}</p>
                <button onclick={handleClose} class="mt-4 px-4 py-2 bg-white/10 hover:bg-white/20 rounded-control text-white text-sm">
                    {$t('common.cancel')}
                </button>
            </div>
        {/if}

        <!-- Visual Guide Overlay -->
        {#if isScanning}
            <div class="absolute inset-0 pointer-events-none border-30 border-black/50">
            <div class="absolute inset-0 border-2 border-white/30 rounded-control">
                <div class="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-primary rounded-tl-control"></div>
                <div class="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-primary rounded-tr-control"></div>
                <div class="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-primary rounded-bl-control"></div>
                <div class="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-primary rounded-br-control"></div>
            </div>
            </div>
            <p class="absolute bottom-6 left-0 right-0 text-center text-white/80 text-sm font-medium drop-shadow-xs px-4">
                {$t('scanner.hint')}
            </p>
        {/if}
    </div>
</Modal>

<style>
  /* Override html5-qrcode styles if needed */
  :global(#reader video) {
      object-fit: cover;
      width: 100% !important;
      height: 100% !important;
      border-radius: 0;
  }
</style>

<script lang="ts" module>
	import type { WithElementRef } from "#lib/utils/cn.js";
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from "svelte/elements";
	import { type VariantProps, tv } from "tailwind-variants";

	export const buttonVariants = tv({
		// On one line, except with the text so enlarged that the label is longer
		// than the whole container: it then wraps, and the button grows.
		base: "inline-flex h-fit min-w-fit max-w-full items-center justify-center gap-2 rounded-control text-center text-sm font-semibold transition-[color,background-color,border-color,transform] duration-150 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 active:scale-[0.98]",
		variants: {
			variant: {
				default: "bg-primary text-primary-foreground hover:bg-primary/90",
				destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
				outline: "border-input bg-card text-foreground hover:bg-muted border",
				secondary: "bg-muted text-foreground hover:bg-muted/70",
				soft: "bg-primary-soft text-primary-soft-foreground hover:bg-primary-soft/70",
				ghost: "text-foreground hover:bg-muted",
				"ghost-destructive": "text-destructive hover:bg-destructive/10",
				link: "text-primary underline-offset-4 hover:underline",
				// A discreet action on a line of its own.
				"link-block": "w-full text-primary hover:bg-primary-soft",
			},
			size: {
				default: "min-h-11 px-4 py-1.5",
				sm: "min-h-9 px-3 py-1",
				lg: "min-h-12 px-6 py-1.5 text-base",
				icon: "h-11 w-11",
				"icon-sm": "h-9 w-9",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>["variant"];
	export type ButtonSize = VariantProps<typeof buttonVariants>["size"];

	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant;
			size?: ButtonSize;
			/** Shows a spinner in place of the leading icon and disables the button */
			loading?: boolean;
		};
</script>

<script lang="ts">
	import { LoaderCircle } from "@lucide/svelte";
	import { cn } from "#lib/utils/index.js";

	let {
		class: className,
		variant = "default",
		size = "default",
		ref = $bindable(null),
		href = undefined,
		type = "button",
		loading = false,
		disabled,
		children,
		...restProps
	}: ButtonProps = $props();
</script>

{#if href}
	<a
		bind:this={ref}
		class={cn(buttonVariants({ variant, size }), className)}
		{href}
		{...restProps}
	>
		{@render children?.()}
	</a>
{:else}
	<button
		bind:this={ref}
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		disabled={disabled || loading}
		aria-busy={loading || undefined}
		{...restProps}
	>
		{#if loading}
			<LoaderCircle class="animate-spin" />
		{/if}
		{@render children?.()}
	</button>
{/if}

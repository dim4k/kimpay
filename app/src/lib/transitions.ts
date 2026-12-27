import * as svelte from 'svelte/transition';
import type { FadeParams, FlyParams, ScaleParams, SlideParams, TransitionConfig } from 'svelte/transition';
import { prefersReducedMotion } from 'svelte/motion';

/**
 * Svelte's transitions, without the motion for people who asked the OS for
 * less: they run through `element.animate()`, which the CSS rule of app.css
 * does not reach. Import them from here, never from 'svelte/transition'.
 */
const STILL: TransitionConfig = { delay: 0, duration: 0 };

export function fade(node: Element, params?: FadeParams): TransitionConfig {
	return prefersReducedMotion.current ? STILL : svelte.fade(node, params);
}

export function fly(node: Element, params?: FlyParams): TransitionConfig {
	return prefersReducedMotion.current ? STILL : svelte.fly(node, params);
}

export function scale(node: Element, params?: ScaleParams): TransitionConfig {
	return prefersReducedMotion.current ? STILL : svelte.scale(node, params);
}

export function slide(node: Element, params?: SlideParams): TransitionConfig {
	return prefersReducedMotion.current ? STILL : svelte.slide(node, params);
}

import type { Page } from '@playwright/test';

// Text on flat CSS surfaces; image/gradient backgrounds need visual review.
export async function contrastIssues(page: Page) {
  return page.evaluate(() => {
    const rgb = (value: string) => value.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
    const blend = (fg: number[], bg: number[]) => fg.slice(0, 3).map((v, i) => v * (fg[3] ?? 1) + bg[i] * (1 - (fg[3] ?? 1)));
    const luminance = (c: number[]) => c.slice(0, 3).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const issues: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      if (!Array.from(element.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue;
      if (!element.getClientRects().length || element.closest('[aria-hidden="true"], svg, script, style')) continue;
      const style = getComputedStyle(element);
      if (style.visibility !== 'visible' || Number(style.opacity) === 0) continue;
      const layers: number[][] = [];
      let image = false;
      for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
        const css = getComputedStyle(parent);
        layers.push(rgb(css.backgroundColor));
        if (css.backgroundImage !== 'none') image = true;
        if ((layers.at(-1)?.[3] ?? 1) === 1) break;
      }
      if (image) continue;
      let background = [255, 255, 255];
      for (const layer of layers.reverse()) background = blend(layer, background);
      const foreground = blend(rgb(style.color), background);
      const a = luminance(foreground), b = luminance(background);
      const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio + .01 < (large ? 3 : 4.5)) issues.push(`${element.tagName}.${element.className}: ${element.textContent?.trim().slice(0, 65)} (${ratio.toFixed(2)}, ${style.color})`);
    }
    return [...new Set(issues)];
  });
}


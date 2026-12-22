export interface AddPatternBadgeOptions {
	container: Element;
	svgfile: string;
	svgStyle?: string;
	tooltipText: string[];
	tooltipStyle: string;
	badgeText?: string;
	badgeStyle?: string;
}

export function addPatternBadge({ container, svgfile, svgStyle, tooltipText, tooltipStyle, badgeText, badgeStyle }: AddPatternBadgeOptions) {
	const badgeTooltip = document.createElement('div');
	badgeTooltip.className = 'bf-tooltip-inner';
	badgeTooltip.setAttribute('style', tooltipStyle);
	for (const text of tooltipText) {
		const badgeTooltipSpan = document.createElement('span');
		badgeTooltipSpan.textContent = text;
		badgeTooltip.appendChild(badgeTooltipSpan);
	}

	const badge = document.createElement('div');
	badge.className = 'bf-tooltip';
	const badgeDiv = document.createElement('div');
	badgeDiv.className = 'bf-badge-text';
	const bgImage = document.createElement('img');
	bgImage.className = 'betterfloat-cw-image';
	bgImage.setAttribute('src', svgfile);
	if (svgStyle) {
		bgImage.setAttribute('style', svgStyle);
	}
	badgeDiv.appendChild(bgImage);

	if (badgeText) {
		const badgeSpan = document.createElement('span');
		badgeSpan.textContent = badgeText;
		if (badgeStyle) {
			badgeSpan.setAttribute('style', badgeStyle);
		}
		badgeDiv.appendChild(badgeSpan);
	}

	badge.appendChild(badgeDiv);
	badge.appendChild(badgeTooltip);
	getBadgeContainer(container)?.appendChild(badge);
}

export function addSvgPatternBadge({ container, svg, svgStyle, tooltipText, tooltipStyle, badgeText, badgeStyle }: Omit<AddPatternBadgeOptions, 'svgfile'> & { svg: string }) {
	const badgeTooltip = document.createElement('div');
	badgeTooltip.className = 'bf-tooltip-inner';
	badgeTooltip.setAttribute('style', tooltipStyle);
	for (const text of tooltipText) {
		const badgeTooltipSpan = document.createElement('span');
		badgeTooltipSpan.textContent = text;
		badgeTooltip.appendChild(badgeTooltipSpan);
	}

	const badge = document.createElement('div');
	badge.className = 'bf-tooltip';
	const badgeDiv = document.createElement('div');
	badgeDiv.className = 'bf-badge-text';
	badgeDiv.innerHTML = svg;
	if (svgStyle) {
		badgeDiv.setAttribute('style', svgStyle);
	}
	if (badgeText) {
		const badgeSpan = document.createElement('span');
		badgeSpan.textContent = badgeText;
		if (badgeStyle) {
			badgeSpan.setAttribute('style', badgeStyle);
		}
		badgeDiv.appendChild(badgeSpan);
	}

	badge.appendChild(badgeDiv);
	badge.appendChild(badgeTooltip);
	getBadgeContainer(container)?.appendChild(badge);
}

function getBadgeContainer(container: Element) {
	const existing = container.querySelector('.badge-container');
	if (existing) {
		const badgeContainer = existing.querySelector('.container') ?? existing;
		badgeContainer.setAttribute('style', 'gap: 5px;');
		return badgeContainer;
	}

	// CSFloat renders the picture in app-item-render (.item-img is only a placeholder),
	// so the badges go after it to stay on top of the image and keep their hover
	const image = container.querySelector('app-item-render') ?? container.querySelector('.item-img');
	if (!image) return null;
	const badgeContainer = document.createElement('div');
	badgeContainer.setAttribute('style', 'position: absolute; top: 5px; left: 5px;');
	image.after(badgeContainer);
	return badgeContainer;
}

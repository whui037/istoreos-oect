'use strict';
'require baseclass';

/*
 * Embed the installed Vantage dashboard in its own document. Its hero tile,
 * data model, RPC polling, animation and interactions remain owned by Vantage.
 */
function create() {
	var container = E('div', { 'class': 'mf-vantage-topology' });
	container.style.marginBottom = '16px';

	var frame = E('iframe', {
		'title': 'Vantage Network path',
		'src': L.url('admin', 'maofan-vantage-topology'),
		'style': 'display:block;width:100%;height:330px;border:0;background:transparent;'
	});
	var status = E('div', { 'class': 'mf-note' }, '正在加载 Vantage 网络拓扑…');
	container.appendChild(status);
	container.appendChild(frame);

	var documentObserver, resizeObserver, themeObserver;
	var frameDocument, observedHero, observedDrawer;
	var loadTimer;

	function disconnectFrame() {
		if (documentObserver) documentObserver.disconnect();
		if (resizeObserver) resizeObserver.disconnect();
		if (themeObserver) themeObserver.disconnect();
		window.clearTimeout(loadTimer);
		observedHero = observedDrawer = null;
	}

	function syncTheme() {
		if (frameDocument)
			frameDocument.documentElement.setAttribute('data-darkmode',
				document.documentElement.getAttribute('data-darkmode') || 'false');
	}

	function fit() {
		if (!observedHero) return;
		var rect = observedHero.getBoundingClientRect();
		if (!rect.height) return;
		var height = Math.ceil(rect.height + 4);
		if (observedDrawer && !observedDrawer.hidden)
			height = Math.max(height, Math.min(760, window.innerHeight - 32));
		if (frame.style.height !== height + 'px') frame.style.height = height + 'px';
		status.hidden = true;
		frame.style.visibility = '';
	}

	function locate() {
		var hero = frameDocument.querySelector('#vt-app .vt-hero');
		var drawer = frameDocument.querySelector('#vt-app .vt-drawer');
		if (hero !== observedHero || drawer !== observedDrawer) {
			resizeObserver.disconnect();
			observedHero = hero;
			observedDrawer = drawer;
			if (hero) resizeObserver.observe(hero);
			if (drawer) resizeObserver.observe(drawer);
		}
		fit();
	}

	function onLoad() {
		disconnectFrame();
		frameDocument = frame.contentDocument;
		if (!frameDocument || !frameDocument.head) return;
		var theme = frameDocument.createElement('link');
		theme.rel = 'stylesheet';
		theme.href = '/luci-static/vantage/vantage.css';
		frameDocument.head.appendChild(theme);

		var style = frameDocument.createElement('style');
		style.textContent = [
			'html, body { margin:0!important; padding:0!important; width:100%!important; height:auto!important; min-height:0!important; overflow:hidden!important; background:transparent!important; }',
			'body > :not(#maincontent) { display:none!important; }',
			'#maincontent, #view { position:static!important; display:block!important; margin:0!important; padding:0!important; width:100%!important; max-width:none!important; min-height:0!important; background:transparent!important; }',
			'#maincontent > :not(#view) { display:none!important; }',
			'#view > :not(#vt-app) { display:none!important; }',
			'#vt-app, #vt-app .vt-body { margin:0!important; padding:0!important; width:100%!important; max-width:none!important; min-height:0!important; }',
			'#vt-app .vt-body > :not(.vt-grid) { display:none!important; }',
			'#vt-app .vt-grid { display:block!important; height:auto!important; min-height:0!important; visibility:visible!important; }',
			'#vt-app .vt-grid > :not(.vt-hero) { display:none!important; }',
			'#vt-app .vt-grid > .vt-hero { display:flex!important; position:relative!important; left:auto!important; top:auto!important; width:100%!important; height:auto!important; margin:0!important; }'
		].join('\n');
		frameDocument.head.appendChild(style);
		syncTheme();
		themeObserver = new MutationObserver(syncTheme);
		themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-darkmode'] });
		resizeObserver = new ResizeObserver(fit);
		documentObserver = new MutationObserver(locate);
		documentObserver.observe(frameDocument.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
		locate();
		loadTimer = window.setTimeout(function() {
			if (!observedHero) {
				frame.style.visibility = 'hidden';
				frame.style.height = '0';
				status.hidden = false;
				status.textContent = 'Vantage 网络拓扑加载失败，请确认 Vantage 仪表盘已安装并可访问。';
			}
		}, 20000);
	}

	frame.style.visibility = 'hidden';
	frame.addEventListener('load', onLoad);

	return {
		element: container,
		destroy: function() {
			disconnectFrame();
			frame.removeEventListener('load', onLoad);
			frame.remove();
			frameDocument = null;
		}
	};
}

return baseclass.extend({ create: create });

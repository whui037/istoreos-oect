'use strict';
'require baseclass';

function formatDuration(value) {
	if (!Number.isFinite(value) || value < 0)
		return '—';
	var seconds = Math.floor(value);
	var days = Math.floor(seconds / 86400);
	var hours = Math.floor(seconds % 86400 / 3600);
	var minutes = Math.floor(seconds % 3600 / 60);
	return (days ? days + '天 ' : '') + hours + '小时 ' + minutes + '分 ' + seconds % 60 + '秒';
}

function formatWallClock(value) {
	if (!Number.isFinite(value))
		return '—';
	return new Date(value).toISOString().slice(0, 19).replace('T', ' ');
}

function create(helpers, overviewUrl) {
	var el = helpers.el;
	var add = helpers.add;
	var icon = helpers.icon;
	var cardHeader = helpers.cardHeader;
	var card = el('section', 'mf-card mf-system-info-card');
	var overview = el('a', 'mf-card-link', '信息概览 ›');
	overview.href = overviewUrl;

	function field(iconName, label, secondary) {
		var value = el('strong', 'mf-system-info-value', '—');
		var detail = secondary ? el('span', 'mf-system-info-detail', '—') : null;
		var node = add(el('div', 'mf-system-info-field'), [
			add(el('div', 'mf-kpi-head mf-system-info-label'), [icon(iconName, 'mf-ico mf-kpi-ico'), el('span', 'mf-kpi-title', label)]),
			value,
			detail
		]);
		return { node: node, value: value, detail: detail };
	}

	var model = field('router', '设备型号');
	var firmware = field('disk', '固件版本', true);
	var clock = field('clock', '系统时间');
	var uptime = field('reboot', '已运行');
	var grid = add(el('div', 'mf-system-info-grid'), [model.node, firmware.node, clock.node, uptime.node]);
	add(card, [cardHeader('router', '系统信息', '', overview), grid]);

	if (!document.getElementById('mf-system-info-style')) {
		var style = el('link');
		style.id = 'mf-system-info-style';
		style.rel = 'stylesheet';
		style.href = L.resource('maofan/system-info.css') + '?v=2';
		document.head.appendChild(style);
	}

	var clockBase = null;
	var uptimeBase = null;
	var receivedAt = 0;
	var lastSnapshot = null;

	function updateClock() {
		if (!card.isConnected)
			return;
		var elapsed = Math.max(0, Math.floor((performance.now() - receivedAt) / 1000));
		clock.value.textContent = formatWallClock(clockBase === null ? NaN : clockBase + elapsed * 1000);
		uptime.value.textContent = formatDuration(uptimeBase === null ? NaN : uptimeBase + elapsed);
	}

	function update(snapshot) {
		var board = snapshot.board || {};
		model.value.textContent = board.model || '—';
		firmware.value.textContent = board.release || '—';
		firmware.detail.textContent = board.kernel ? '内核 ' + board.kernel : '内核 —';
		if (lastSnapshot !== snapshot) {
			lastSnapshot = snapshot;
			var parsed = typeof snapshot.system_time === 'string'
				? Date.parse(snapshot.system_time.replace(' ', 'T') + 'Z') : NaN;
			clockBase = Number.isFinite(parsed) ? parsed : null;
			uptimeBase = Number.isFinite(snapshot.uptime) ? snapshot.uptime : null;
			receivedAt = performance.now();
		}
		updateClock();
	}

	var timer = window.setInterval(updateClock, 1000);
	return {
		element: card,
		update: update,
		destroy: function() { window.clearInterval(timer); }
	};
}

return baseclass.extend({ create: create });

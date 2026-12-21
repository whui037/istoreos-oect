'use strict';
'require baseclass';

var REFRESH_MS = 20000;
var REQUEST_TIMEOUT_MS = 8000;

function list(value) {
	return Array.isArray(value) ? value : [];
}

function usage(value) {
	if (value == null || value === '') return null;
	var number = Number(value);
	return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : null;
}

function mountedPartitions(disk) {
	return list(disk.childrens).filter(function(part) {
		return part && typeof part.mountPoint === 'string' && part.mountPoint.charAt(0) === '/' && part.filesystem !== 'swap';
	});
}

function directoryUrl(path, base) {
	var target = path.indexOf('/mnt/') === 0 ? '/' + path.slice(5) : '/root' + path;
	return base + '?path=' + encodeURIComponent(target);
}

async function readDisks(url, signal) {
	var response = await fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: signal });
	if (!response.ok) throw Error('HTTP ' + response.status);
	var payload = await response.json();
	if (!payload || payload.error || (payload.success != null && Number(payload.success) !== 0) || !payload.result || !Array.isArray(payload.result.disks))
		throw Error('磁盘数据不可用');
	return payload.result.disks.filter(function(disk) { return disk && typeof disk === 'object'; });
}

function create(helpers, urls) {
	var el = helpers.el;
	var add = helpers.add;
	var icon = helpers.icon;
	var cardHeader = helpers.cardHeader;
	var card = el('section', 'mf-card mf-disk-info-card');
	var content = el('div', 'mf-disk-content');
	var status = el('p', 'mf-disk-status mf-note', '正在读取磁盘信息…');
	var fileManager = add(el('a', 'mf-btn mf-disk-file-button'), [icon('disk', 'mf-ico mf-btn-ico'), el('span', '', '文件管理')]);
	fileManager.href = urls.fileManager;
	var refreshButton = add(el('button', 'mf-btn mf-disk-refresh'), [icon('refresh', 'mf-ico mf-btn-ico'), el('span', '', '刷新')]);
	refreshButton.type = 'button';
	var actions = add(el('div', 'mf-disk-actions'), [refreshButton, fileManager]);

	function shortcut(label, href) {
		var link = el('a', 'mf-card-link', label + ' ›');
		link.href = href;
		return link;
	}

	var footer = add(el('div', 'mf-disk-footer'), [
		shortcut('磁盘管理', urls.diskManager), shortcut('挂载点', urls.mounts),
		shortcut('S.M.A.R.T.', urls.smart), shortcut('RAID 管理', urls.raid)
	]);
	add(card, [cardHeader('disk', '磁盘信息', '', actions), status, content, footer]);

	if (!document.getElementById('mf-disk-info-style')) {
		var style = el('link');
		style.id = 'mf-disk-info-style';
		style.rel = 'stylesheet';
		style.href = L.resource('maofan/disk-info.css') + '?v=2';
		document.head.appendChild(style);
	}

	function diskTile(disk, system) {
		var tile = el('div', 'mf-disk-tile');
		var heading = add(el('div', 'mf-disk-tile-heading'), [
			icon(system ? 'router' : 'disk', 'mf-ico'),
			el('strong', 'mf-disk-name', disk.name || disk.path || '未知磁盘'),
			el('span', 'mf-disk-size', disk.size || disk.total || '—')
		]);
		var model = disk.venderModel ? el('div', 'mf-disk-model', disk.venderModel) : null;
		add(tile, [heading, model]);

		var percent = usage(disk.usage);
		var mounted = mountedPartitions(disk);
		if (disk.errorInfo) {
			tile.appendChild(el('div', 'mf-disk-warning', disk.errorInfo));
		} else if (system || mounted.length) {
			var percentText = percent === null ? '—' : percent + '%';
			var fill = el('div', 'mf-bar-fill ' + (percent >= 90 ? 'mf-bar-danger' : percent >= 75 ? 'mf-bar-warn' : 'mf-bar-down'));
			fill.style.width = (percent || 0) + '%';
			var track = add(el('div', 'mf-bar-track mf-disk-track'), [fill]);
			track.setAttribute('role', 'progressbar');
			track.setAttribute('aria-label', '磁盘使用率');
			if (percent !== null) track.setAttribute('aria-valuenow', String(percent));
			var statistics = add(el('div', 'mf-disk-stats'), [
				el('span', '', '已使用 ' + (disk.used || '—')),
				el('strong', '', percentText)
			]);
			add(tile, [track, statistics]);
			if (system) tile.appendChild(el('div', 'mf-disk-note', '系统根目录 · 仅统计已挂载分区'));
		} else {
			tile.appendChild(el('div', 'mf-disk-note', '未挂载'));
		}

		if (disk.smartWarning)
			tile.appendChild(el('div', 'mf-disk-warning', 'S.M.A.R.T. 异常'));

		if (mounted.length && !system) {
			var parts = el('div', 'mf-disk-parts');
			mounted.forEach(function(part) {
				var link = el('a', 'mf-disk-path', part.mountPoint);
				link.href = directoryUrl(part.mountPoint, urls.fileManager);
				link.title = '打开文件管理：' + part.mountPoint;
				var detail = [part.filesystem ? String(part.filesystem).toUpperCase() : '', part.total || '', part.isReadOnly ? '只读' : ''].filter(Boolean).join(' · ');
				var row = add(el('div', 'mf-disk-part'), [icon('nas', 'mf-ico'), link, el('span', 'mf-disk-part-meta', detail)]);
				parts.appendChild(row);
			});
			tile.appendChild(parts);
		}
		return tile;
	}

	function group(title, disks, system) {
		var section = el('div', 'mf-disk-group');
		section.appendChild(el('h4', 'mf-disk-group-title', title));
		if (!disks.length) section.appendChild(el('p', 'mf-note mf-disk-empty', system ? '未读取到系统磁盘' : '暂无已挂载磁盘'));
		else disks.forEach(function(disk) { section.appendChild(diskTile(disk, system)); });
		return section;
	}

	var diskData = null, raidData = null, previous = null;
	var timer = null, controller = null, stopped = false, busy = false;

	function render() {
		var key = JSON.stringify([diskData, raidData]);
		if (previous === key) return;
		previous = key;
		var disks = diskData || [];
		var system = disks.filter(function(disk) { return disk.isSystemRoot; });
		var mounted = disks.filter(function(disk) { return !disk.isSystemRoot && mountedPartitions(disk).length; });
		var unmounted = disks.filter(function(disk) { return !disk.isSystemRoot && !mountedPartitions(disk).length; });
		var groups = [group('系统根目录', system, true), group('已挂载磁盘', mounted, false)];
		if (unmounted.length) groups.push(group('未挂载磁盘', unmounted, false));
		if (raidData && raidData.length) groups.push(group('RAID 设备', raidData, false));
		content.replaceChildren.apply(content, groups);
	}

	async function refresh() {
		if (stopped || busy) return;
		clearTimeout(timer);
		if (document.hidden) {
			timer = setTimeout(refresh, REFRESH_MS);
			return;
		}
		busy = true;
		refreshButton.disabled = true;
		refreshButton.classList.add('is-spinning');
		controller = new AbortController();
		var timeout = setTimeout(function() { controller.abort(); }, REQUEST_TIMEOUT_MS);
		try {
			var result = await Promise.allSettled([
				readDisks(L.url('istore', 'nas', 'disk', 'status') + '/', controller.signal),
				readDisks(L.url('istore', 'raid', 'list') + '/', controller.signal)
			]);
			if (stopped) return;
			if (result[0].status === 'fulfilled') diskData = result[0].value;
			if (result[1].status === 'fulfilled') raidData = result[1].value;
			if (diskData !== null) render();
			var failures = [];
			if (result[0].status === 'rejected') failures.push('磁盘信息');
			if (result[1].status === 'rejected') failures.push('RAID 信息');
			status.textContent = failures.length ? failures.join('、') + '刷新失败，可点击刷新重试。' : '';
			status.hidden = !failures.length;
		} finally {
			clearTimeout(timeout);
			controller = null;
			busy = false;
			refreshButton.disabled = false;
			refreshButton.classList.remove('is-spinning');
			if (!stopped) timer = setTimeout(refresh, REFRESH_MS);
		}
	}

	refreshButton.addEventListener('click', refresh);
	refresh();
	return {
		element: card,
		destroy: function() {
			stopped = true;
			clearTimeout(timer);
			if (controller) controller.abort();
		}
	};
}

return baseclass.extend({ create: create });

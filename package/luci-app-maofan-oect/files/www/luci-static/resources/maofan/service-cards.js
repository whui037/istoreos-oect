'use strict';
'require baseclass';
'require ui';
'require rpc';

var serviceList = rpc.declare({ object: 'service', method: 'list', params: ['name'], expect: { '': {} } });
var readConfig = rpc.declare({ object: 'uci', method: 'get', params: ['config', 'section'], expect: { values: {} } });

var storage = [
	{ id: 'openlist', name: 'OpenList', icon: 'link', route: ['services', 'openlist', 'config'] },
	{ id: 'sambas', name: 'SAMBA', icon: 'nas', route: ['nas', 'unishare'] },
	{ id: 'linkease', name: '易有云', icon: 'globe', route: ['services', 'linkease'] }
];
var downloads = [
	{ id: 'aria2', name: 'Aria2', icon: 'down', route: ['services', 'aria2'] },
	{ id: 'qbittorrent', name: 'qBittorrent', icon: 'down', route: ['nas', 'qBittorrent'] },
	{ id: 'transmission', name: 'Transmission', icon: 'down', route: ['services', 'transmission'] }
];

function state(id, data, isStorage) {
	if (!data) return ['读取中', false];
	var item = data[id] || {};
	if (id === 'openlist') return item.status === 'running' ? ['运行中', true] :
		item.status === 'stopped' ? ['未运行', false] : ['状态未知', false];
	if (isStorage) {
		var enabled = id === 'sambas' ? Array.isArray(item) && item.length > 0 :
			id === 'linkease' ? !!item.enabel : !!item.path;
		return [id === 'linkease' ? (enabled ? '已配置' : '未配置') : (enabled ? '已启用' : '未启用'), enabled];
	}
	return item.status === 'running' ? ['运行中', true] :
		item.status === 'stopped' ? ['已停止', false] :
		item.status === 'not installed' ? ['未安装', false] : ['状态未知', false];
}

async function read(path, signal) {
	var response = await fetch(L.url.apply(L, ['istore'].concat(path)) + '/', {
		credentials: 'same-origin', cache: 'no-store', signal: signal
	});
	if (!response.ok) throw Error('HTTP ' + response.status);
	var payload = await response.json();
	if (!payload || payload.error || (payload.success != null && Number(payload.success) !== 0) || !payload.result)
		throw Error('服务数据不可用');
	return payload.result;
}

async function readStorage(signal) {
	var results = await Promise.allSettled([
		read(['u', 'nas', 'service', 'status'], signal),
		serviceList('openlist'),
		readConfig('openlist', 'config')
	]);
	if (results[0].status !== 'fulfilled') throw results[0].reason;
	var data = results[0].value;
	var services = results[1].value;
	var config = results[2].value;
	var instances = services && services.openlist && services.openlist.instances;
	var running = instances && Object.keys(instances).some(function(name) { return instances[name].running === true; });
	data.openlist = {
		status: results[1].status === 'fulfilled' ? (running ? 'running' : 'stopped') : 'unknown',
		port: config ? config.listen_http_port || '5244' : null
	};
	return data;
}

function create(helpers) {
	var el = helpers.el, add = helpers.add, icon = helpers.icon;
	var root = el('div', 'mf-service-grid');
	var fileManager = L.url('admin', 'services', 'linkease', 'file') + '/';
	var stopped = false, timer, controller;

	function link(label, href, external) {
		var node = el('a', 'mf-service-link', label);
		node.href = href;
		if (external) {
			node.target = '_blank';
			node.rel = 'noopener noreferrer';
		}
		return node;
	}

	function directory(path) {
		if (!path) return el('span', '', '—');
		var target = path.indexOf('/mnt/') === 0 ? '/' + path.slice(5) : '/root' + path;
		return link(path, fileManager + '?path=' + encodeURIComponent(target), true);
	}

	function button(label, iconName, handler) {
		var node = add(el('button', 'mf-btn'), [icon(iconName, 'mf-ico mf-btn-ico'), el('span', '', label)]);
		node.type = 'button';
		node.addEventListener('click', handler);
		return node;
	}

	function row(label, value) {
		return add(el('div', 'mf-row mf-service-row'), [
			el('span', 'mf-row-label mf-service-label', label),
			typeof value === 'string' ? el('span', 'mf-row-val mf-service-value', value) : value
		]);
	}

	function serviceAddress(port) {
		return 'http://' + location.hostname + ':' + port;
	}

	function card(isStorage) {
		var items = isStorage ? storage : downloads;
		var selected = null, data = null, previous = null;
		var section = el('section', 'mf-card mf-service-card');
		var tabs = el('div', 'mf-seg mf-service-tabs');
		var details = el('div', 'mf-service-details');
		var message = el('p', 'mf-note', '正在读取服务状态…');
		var action = button(isStorage ? '存储配置' : '下载管理', 'settings', manage);
		add(section, [helpers.cardHeader(isStorage ? 'nas' : 'down', isStorage ? '存储服务' : '下载服务', '', action), tabs, message, details]);

		function managementLink(item) {
			var missing = !isStorage && data && (data[item.id] || {}).status === 'not installed';
			return link(missing ? '前往 iStore 安装' : '打开配置', missing ?
				L.url('admin', 'store') : L.url.apply(L, ['admin'].concat(item.route)));
		}

		function manage() {
			var contents = items.map(function(item) {
				return row(item.name + ' · ' + state(item.id, data, isStorage)[0], managementLink(item));
			});
			ui.showModal(isStorage ? '存储配置' : '下载管理', [
				add(el('div', 'mf-service-management'), contents),
				add(el('div', 'right'), [button('关闭', 'settings', function() { ui.hideModal(); })])
			]);
		}

		function render() {
			if (!selected) selected = items.find(function(item) { return state(item.id, data, isStorage)[1]; }) || items[0];
			tabs.replaceChildren.apply(tabs, items.map(function(item) {
				var status = state(item.id, data, isStorage);
				var tab = add(el('button', 'mf-seg-btn mf-service-tab' + (item === selected ? ' is-active' : '')), [
					icon(item.icon, 'mf-ico'),
					el('strong', '', item.name),
					el('span', 'mf-badge-sm mf-service-state' + (status[1] ? ' ok' : ''), status[0])
				]);
				tab.type = 'button';
				tab.setAttribute('aria-pressed', String(item === selected));
				tab.addEventListener('click', function() { selected = item; render(); });
				return tab;
			}));
			details.replaceChildren();
			if (!data) return;
			var id = selected.id, value = data[id] || {};
			var lines = [];
			if (isStorage) {
				if (id === 'sambas' && Array.isArray(value)) {
					value.forEach(function(share) {
						lines.push(row('smb://' + location.hostname + '/' + share.shareName, directory(share.path)));
					});
				} else if (id === 'openlist') {
					if (value.port && value.status === 'running') {
						var address = serviceAddress(value.port);
						lines.push(row('访问地址', link(address, address, true)));
					}
				} else if (id === 'linkease') {
					if (value.enabel && value.port) {
						var address = serviceAddress(value.port);
						lines.push(row('访问地址', link(address, address, true)));
					}
					lines.push(row('客户端', link('易有云官网', 'https://www.linkease.com/', true)));
				}
			} else {
				if (value.downloadPath) lines.push(row('下载目录', directory(value.downloadPath)));
				if (value.webPath && value.status === 'running') {
					var address = value.webPath.charAt(0) === ':' ? 'http://' + location.hostname + value.webPath :
						location.origin + '/' + value.webPath.replace(/^\/+/, '');
					lines.push(row('网络地址', link(address, address, true)));
					if (id === 'aria2' && value.rpcPort) {
						lines.push(button('自动配置 AriaNg', 'link', function() {
							var token = encodeURIComponent(btoa(value.rpcToken || ''));
							var url = address.replace(/\/$/, '') + '/#!/settings/rpc/set/http/' +
								encodeURIComponent(location.hostname) + '/' + value.rpcPort + '/jsonrpc/' + token;
							window.open(url, '_blank', 'noopener,noreferrer');
						}));
					}
				}
				lines.push(row('远程下载', link('易有云 APP 使用指南', 'https://doc.linkease.com/zh/guide/linkease_app/tutorial.html', true)));
			}
			lines.push(add(el('div', 'mf-service-footer'), [managementLink(selected)]));
			add(details, lines);
		}

		// Keep the initial selection unset until the first successful status response.
		render();
		selected = null;
		return {
			element: section,
			update: function(result) {
				if (result.status !== 'fulfilled') {
					message.hidden = false;
					message.textContent = '服务状态刷新失败，将自动重试。';
					return;
				}
				message.hidden = true;
				var key = JSON.stringify(result.value);
				if (previous !== key) {
					previous = key;
					data = result.value;
					render();
				}
			}
		};
	}

	var storageCard = card(true), downloadCard = card(false);
	add(root, [storageCard.element, downloadCard.element]);
	if (!document.getElementById('mf-service-cards-style')) {
		var style = el('link');
		style.id = 'mf-service-cards-style';
		style.rel = 'stylesheet';
		style.href = L.resource('maofan/service-cards.css') + '?v=3';
		document.head.appendChild(style);
	}

	async function refresh() {
		if (stopped) return;
		if (!document.hidden) {
			controller = new AbortController();
			var timeout = setTimeout(function() { controller.abort(); }, 8000);
			try {
				var result = await Promise.allSettled([
					readStorage(controller.signal),
					read(['guide', 'download-service', 'status'], controller.signal)
				]);
				if (!stopped) {
					storageCard.update(result[0]);
					downloadCard.update(result[1]);
				}
			} finally {
				clearTimeout(timeout);
				controller = null;
			}
		}
		if (!stopped) timer = setTimeout(refresh, 20000);
	}
	refresh();
	return {
		element: root,
		destroy: function() {
			stopped = true;
			clearTimeout(timer);
			if (controller) controller.abort();
		}
	};
}
return baseclass.extend({ create: create });

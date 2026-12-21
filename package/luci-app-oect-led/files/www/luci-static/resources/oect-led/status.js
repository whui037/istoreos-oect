'use strict';
'require fs';
'require poll';

var modes = {manual:'手动', auto:'系统状态', off:'关闭'};
var colors = {
	red:['红色','#ef4444'], green:['绿色','#22c55e'], blue:['蓝色','#3b82f6'],
	yellow:['黄色','#eab308'], pink:['粉色','#ec4899'], cyan:['青色','#06b6d4'],
	white:['白色','#fff'], off:['熄灭','#8792a2']
};
var effects = {steady:'常亮', breathe:'呼吸', off:''};
var reasons = {
	normal:'系统正常', temperature:'CPU 温度超限', disk:'磁盘容量超限',
	cpu:'CPU 使用率超限', memory:'内存使用率超限', network:'网络异常',
	night:'夜间自动熄灯已生效', disabled:'指示灯已关闭', error:'呼吸灯运行异常'
};

function lamp(color, effect, size) {
	var resolution = size === 'small' ? 18 : 64;
	var canvas = E('canvas', {
		class: 'oect-led-lamp ' + (size || '') + ' effect-' + (effect || 'steady'),
		width: resolution,
		height: resolution,
		'aria-hidden': 'true'
	});
	// Keep the actual LED color independent of dark-mode stylesheet rewriting.
	var context = canvas.getContext('2d');
	context.fillStyle = colors[color][1];
	context.fillRect(0, 0, resolution, resolution);
	return canvas;
}

function effectLabel(color, effect) {
	return colors[color][0] + (effects[effect] || '');
}

function condition(label, detail, color, effect, active) {
	var outcome = color
		? E('span', {class:'oect-led-outcome'}, [lamp(color, 'steady', 'small'), effectLabel(color, effect)])
		: E('span', {class:'oect-led-outcome muted'}, '未启用');
	return E('li', {class: 'oect-led-rule' + (active ? ' active' : '')}, [
		E('div', {}, [E('strong', {}, label), detail ? E('div', {class:'oect-led-rule-detail'}, detail) : '']),
		outcome
	]);
}

function appliedRules(state) {
	var cfg = state.settings;
	var rows = [];
	if (state.mode === 'auto') {
		rows.push(
			condition('系统正常', '', cfg.normal_color || 'cyan', cfg.normal_effect || 'steady', state.reason === 'normal'),
			condition('CPU 使用率', '≥ ' + cfg.cpu_threshold + '%', cfg.cpu_color || 'yellow', cfg.cpu_effect || 'steady', state.reason === 'cpu'),
			condition('内存使用率', '≥ ' + cfg.mem_threshold + '%', cfg.memory_color || 'yellow', cfg.memory_effect || 'steady', state.reason === 'memory'),
			condition('磁盘使用率', '任意已挂载磁盘 ≥ ' + cfg.disk_threshold + '%', cfg.disk_color || 'pink', cfg.disk_effect || 'steady', state.reason === 'disk'),
			condition('CPU 温度', '≥ ' + cfg.temperature + ' °C', cfg.temperature_color || 'pink', cfg.temperature_effect || 'steady', state.reason === 'temperature'),
			condition('网络异常', cfg.network_check === '1' ? '检测 ' + cfg.ping_host : '', cfg.network_check === '1' ? (cfg.network_color || 'white') : null, cfg.network_effect || 'breathe', state.reason === 'network')
		);
	} else if (state.mode === 'manual') {
		rows.push(condition('设定颜色', '', cfg.color, cfg.manual_effect || 'steady', false));
	}
	return rows;
}

function paint(card, state) {
	var cfg = state.settings;
	var children = [
		E('div', {class:'oect-led-card-header'}, [
			E('div', {}, [E('div', {class:'oect-led-eyebrow'}, '当前工作模式'), E('h3', {class:'oect-led-mode'}, modes[state.mode])]),
			E('span', {class:'oect-led-live'}, [E('span', {class:'oect-led-live-dot'}), '实时'])
		]),
		E('div', {class:'oect-led-hero'}, [
			lamp(state.color, state.effect, 'large'),
			E('div', {}, [
				E('div', {class:'oect-led-current-label'}, '当前灯效'),
				E('strong', {class:'oect-led-current'}, effectLabel(state.color, state.effect)),
				reasons[state.reason] ? E('div', {class:'oect-led-reason'}, reasons[state.reason]) : ''
			])
		])
	];
	if (state.mode !== 'off') {
		children.push(E('div', {class:'oect-led-schedule'}, [
			E('div', {}, [
				E('strong', {}, '夜间自动熄灯'),
				E('div', {class:'oect-led-rule-detail'}, cfg.night === '1' ? cfg.night_start + ' – ' + cfg.night_end : '未设置熄灯时段')
			]),
			E('span', {class:'oect-led-pill' + (cfg.night === '1' ? ' enabled' : '')}, state.reason === 'night' ? '熄灯中' : cfg.night === '1' ? '已启用' : '未启用')
		]));
	}
	var rules = appliedRules(state);
	if (rules.length) children.push(
		E('h4', {class:'oect-led-rules-title'}, '已生效的灯光规则'),
		E('ul', {class:'oect-led-rules'}, rules)
	);
	card.replaceChildren.apply(card, children);
}

function render() {
	var card = E('aside', {class:'oect-led-card','aria-label':'当前 LED 工作状态'}, [
		E('div', {class:'oect-led-eyebrow'}, '当前工作模式'),
		E('p', {class:'oect-led-placeholder'}, '正在读取运行状态…')
	]);
	var lastUpdate, observedAt = 0, attached = false, fingerprint;
	function unavailable() {
		if (fingerprint === 'unavailable') return;
		fingerprint = 'unavailable';
		card.replaceChildren(
			E('div', {class:'oect-led-eyebrow'}, '当前工作模式'),
			E('p', {class:'oect-led-placeholder'}, '暂未获取运行状态')
		);
	}
	function refresh() {
		if (card.isConnected) attached = true;
		else if (attached) { poll.remove(refresh); return Promise.resolve(); }
		return fs.read('/var/run/oect-led.status').then(function(raw) {
			var state = JSON.parse(raw);
			if (lastUpdate !== state.updated) {
				lastUpdate = state.updated;
				observedAt = Date.now();
			}
			if (!modes[state.mode] || !colors[state.color] || !state.settings || Date.now() - observedAt > 15000)
				return unavailable();
			var next = JSON.stringify([state.mode,state.color,state.effect,state.reason,state.settings]);
			if (next !== fingerprint) {
				paint(card, state);
				fingerprint = next;
			}
		}).catch(unavailable);
	}
	poll.add(refresh, 3);
	return card;
}

return L.Class.extend({render:render});

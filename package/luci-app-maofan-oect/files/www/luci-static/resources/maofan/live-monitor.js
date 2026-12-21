/* Derived from MaoFan v1.3.1 and modified by the iStoreOS OECT project (Apache-2.0). */
'use strict';
'require baseclass';
'require maofan.core as core';

function create(h) {
	var el = h.el, add = h.add;
	var history = [], lastTime = null;
	var css = el('link');
	css.rel = 'stylesheet';
	css.href = L.resource('maofan/live-monitor.css') + '?v=3';
	if (!document.getElementById('mf-live-monitor-style')) {
		css.id = 'mf-live-monitor-style';
		document.head.appendChild(css);
	}

	function graph(colors) {
		var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('viewBox', '0 0 300 48');
		svg.setAttribute('preserveAspectRatio', 'none');
		svg.setAttribute('class', 'mf-monitor-graph');
		svg.setAttribute('aria-hidden', 'true');
		var lines = colors.map(function(color) {
			var line = document.createElementNS(svg.namespaceURI, 'polyline');
			line.setAttribute('fill', 'none');
			line.setAttribute('stroke', color);
			line.setAttribute('stroke-width', '2');
			line.setAttribute('vector-effect', 'non-scaling-stroke');
			svg.appendChild(line);
			return line;
		});
		return { node: svg, update: function(series, maximum) {
			var valid = series.map(function(points) {
				return points.filter(function(p) { return Number.isFinite(p.value); });
			});
			var max = maximum || valid.reduce(function(highest, points) {
				return points.reduce(function(high, p) { return Math.max(high, p.value); }, highest);
			}, 1);
			var end = lastTime || 0;
			lines.forEach(function(line, i) {
				line.setAttribute('points', valid[i].map(function(p) {
					return (p.time - end + 300) + ',' + (46 - Math.min(1, Math.max(0, p.value / max)) * 44);
				}).join(' '));
			});
		} };
	}

	function meter() {
		var used = el('span', 'mf-monitor-used');
		var cache = el('span', 'mf-monitor-cache');
		return { node: add(el('div', 'mf-monitor-meter'), [used, cache]), update: function(a, b) {
			used.style.width = Math.max(0, Math.min(100, a || 0)) + '%';
			cache.style.width = Math.max(0, Math.min(100 - (a || 0), b || 0)) + '%';
		} };
	}

	function metric(title, icon, visual) {
		var value = el('strong', 'mf-monitor-value', '—');
		var detail = el('div', 'mf-note', '—');
		var node = add(el('section', 'mf-card mf-monitor-metric'), [
			add(el('div', 'mf-kpi-head'), [h.icon(icon, 'mf-kpi-ico'), el('span', 'mf-kpi-title', title)]),
			value, detail, visual.node
		]);
		return { node: node, value: value, detail: detail };
	}

	var trafficGraph = graph(['var(--mf-down)', 'var(--mf-up)']);
	var cpuGraph = graph(['var(--mf-accent)']);
	var memoryMeter = meter();
	var uplink = metric('上下行速率', 'link', trafficGraph);
	uplink.node.classList.add('mf-monitor-uplink');
	uplink.value.classList.add('mf-monitor-rate-down');
	uplink.detail.classList.add('mf-monitor-rate-up');
	var cpu = metric('CPU', 'chart', cpuGraph);
	var memory = metric('内存', 'devices', memoryMeter);
	var metrics = add(el('div', 'mf-metrics mf-monitor-metrics'), [uplink.node, cpu.node, memory.node]);

	var uptime = el('span', 'mf-note');
	var system = el('section', 'mf-card mf-monitor-system');
	var systemCpu = el('strong', 'mf-monitor-value', '—');
	var systemLoad = el('div', 'mf-note', '—');
	var systemGraph = graph(['var(--mf-accent)']);
	var cores = el('div', 'mf-monitor-cores');
	var systemMem = el('strong', 'mf-monitor-value', '—');
	var systemMemMeter = meter();
	var memoryLegend = el('div', 'mf-monitor-legend');
	var diskUsage = el('div', 'mf-note', '—'), systemDiskMeter = meter();
	var tempUsage = el('div', 'mf-note', '—'), tempMeter = meter();
	var cpuSection = add(el('div', 'mf-monitor-section'), [
		el('div', 'mf-monitor-label', 'CPU'), systemCpu, systemLoad,
		add(el('div', 'mf-monitor-cpu-row'), [systemGraph.node, cores]),
		el('span', 'mf-note', '最近 5 分钟 · 每核使用率')
	]);
	var memorySection = add(el('div', 'mf-monitor-section'), [
		el('div', 'mf-monitor-label', '内存'), systemMem, systemMemMeter.node, memoryLegend
	]);
	var storageSection = add(el('div', 'mf-monitor-section'), [
		el('div', 'mf-monitor-label', '存储'), el('div', '', '根文件系统'), diskUsage, systemDiskMeter.node,
		el('div', '', '临时文件系统 (RAM)'), tempUsage, tempMeter.node
	]);
	add(system, [h.cardHeader('router', '系统监控', '', uptime),
		add(el('div', 'mf-monitor-details'), [cpuSection, memorySection, storageSection])
	]);

	function percent(value, total) {
		return Number.isFinite(value) && total > 0 ? Math.min(100, Math.max(0, value / total * 100)) : null;
	}
	function pct(value) { return value == null ? '—' : Math.round(value) + '%'; }
	function duration(seconds) {
		return Number.isFinite(seconds) ? Math.floor(seconds / 86400) + ' 天 ' + Math.floor(seconds % 86400 / 3600) + ' 小时' : '—';
	}
	function disk(data) {
		var total = data && data.btotal * data.frsize;
		var available = data && data.bavail * data.frsize;
		var used = total != null && available != null ? Math.max(0, total - available) : null;
		return { total: total, available: available, used: used, pct: percent(used, total) };
	}
	function capacity(value) {
		if (!Number.isFinite(value)) return '—';
		if (value >= 1073741824) return (value / 1073741824).toFixed(2) + ' GiB';
		if (value >= 1048576) return (value / 1048576).toFixed(1) + ' MiB';
		return (value / 1024).toFixed(0) + ' KiB';
	}
	function detail(node, value, total) {
		node.textContent = capacity(value) + ' / ' + capacity(total);
	}

	function update(s, rates, samples, wan) {
		wan = wan || s.wan || {};
		var previous = s._previous || {};
		var cpuValue = core.cpu(s.cpu, previous.cpu);
		if (cpuValue == null) cpuValue = s.cpu_percent;
		if (s.time !== lastTime) {
			lastTime = s.time;
			history = history.filter(function(p) { return p.time >= s.time - 300 && p.time <= s.time; });
			history.push({ time: s.time, value: cpuValue });
		}
		var port = (s.ports || []).find(function(p) { return p.name === (wan.phys_device || wan.device); });
		var speed = port && port.speed ? (port.speed >= 1000 ? port.speed / 1000 + ' Gbps' : port.speed + ' Mbps') : '';
		var link = [wan.device, speed].filter(Boolean).join(' · ');
		uplink.value.textContent = '↓ ' + core.rate(rates.rx);
		uplink.detail.textContent = '↑ ' + core.rate(rates.tx);
		var multiWan = Array.isArray(s.wans) && s.wans.length > 1;
		uplink.node.title = multiWan ? s.wans.map(function(w) {
			return (w.label || w.name) + ' · ' + (w.up ? '↓ ' + core.rate(w.rate && w.rate.rx) + ' ↑ ' + core.rate(w.rate && w.rate.tx) : '离线');
		}).join('\n') : link;
		var recent = samples.filter(function(p) { return p.time >= s.time - 300; });
		trafficGraph.update(['rx', 'tx'].map(function(key) {
			return recent.map(function(p) { return { time: p.time, value: p[key] }; });
		}));
		cpu.value.textContent = systemCpu.textContent = pct(cpuValue);
		var loads = s.load_avg || [];
		var temperature = Number.isFinite(s.temperature) ? s.temperature.toFixed(1) + ' °C' : '';
		var frequency = s.cpu_freq_mhz ? (s.cpu_freq_mhz >= 1000 ? (s.cpu_freq_mhz / 1000).toFixed(1) + ' GHz' : s.cpu_freq_mhz + ' MHz') : '';
		cpu.detail.textContent = [loads.length ? '负载 ' + loads[0] : '', s.cpu_cores ? s.cpu_cores + ' 核' : '', temperature].filter(Boolean).join(' · ') || '—';
		systemLoad.textContent = [loads.length ? '平均负载 ' + loads.join(' · ') : '', s.cpu_cores ? s.cpu_cores + ' 核' : '', frequency].filter(Boolean).join(' · ') || '—';
		cpuGraph.update([history], 100);
		systemGraph.update([history], 100);
		cores.replaceChildren.apply(cores, (s.cpu_ticks_by_core || []).map(function(ticks, i) {
			var value = core.cpu(ticks, (previous.cpu_ticks_by_core || [])[i]);
			var fill = el('span', 'mf-monitor-core-fill');
			fill.style.height = (value == null ? 0 : Math.max(0, Math.min(100, value))) + '%';
			var bar = add(el('div', 'mf-monitor-core'), [fill]);
			bar.title = 'CPU ' + i + ' · ' + pct(value);
			return bar;
		}));

		var mem = s.memory || {};
		var avail = mem.available != null ? mem.available : mem.free;
		var used = mem.total && avail != null ? Math.max(0, mem.total - avail) : null;
		var reclaimable = avail != null && mem.free != null ? Math.max(0, avail - mem.free) : null;
		var usedPct = percent(used, mem.total);
		memory.value.textContent = systemMem.textContent = pct(usedPct);
		detail(memory.detail, used, mem.total);
		memoryMeter.update(usedPct, percent(reclaimable, mem.total));
		systemMemMeter.update(usedPct, percent(reclaimable, mem.total));
		memoryLegend.replaceChildren.apply(memoryLegend, [['已用', used], ['可回收', reclaimable], ['空闲', mem.free]].map(function(item) {
			return add(el('div'), [el('span', 'mf-note', item[0]), el('strong', '', capacity(item[1]))]);
		}));
		var root = disk(s.storage), tmp = disk(s.temporary_storage);
		memoryMeter.node.classList.toggle('is-warn', usedPct != null && usedPct > 70);
		systemMemMeter.node.classList.toggle('is-warn', usedPct != null && usedPct > 70);
		var diskLow = root.available != null && root.available < 2 * 1048576;
		systemDiskMeter.node.classList.toggle('is-warn', root.pct != null && root.pct >= 80);
		systemDiskMeter.node.classList.toggle('is-danger', diskLow);
		detail(diskUsage, root.used, root.total);
		if (diskLow) diskUsage.textContent += '（空间不足）';
		systemDiskMeter.update(root.pct);
		detail(tempUsage, tmp.used, tmp.total);
		tempMeter.update(tmp.pct);
		uptime.textContent = '已运行 ' + duration(s.uptime);
	}

	return { metrics: metrics, system: system, update: update };
}

return baseclass.extend({ create: create });

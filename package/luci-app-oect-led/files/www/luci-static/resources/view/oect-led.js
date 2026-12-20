'use strict';
'require view';
'require form';
'require fs';
'require poll';

function liveStatus() {
	var text = E('strong', {}, '正在读取…');
	var dot = E('span', {style:'display:inline-block;width:12px;height:12px;border:1px solid #a0a0a0;border-radius:50%;background:#777;flex:none'});
	var row = E('div', {style:'display:flex;align-items:center;gap:10px;min-height:28px'}, [dot, text]);
	var modes = {manual:'手动颜色',breathe:'呼吸灯',auto:'系统状态',off:'关闭'};
	var colors = {red:['红色','#e53935'],green:['绿色','#34b853'],blue:['蓝色','#3489ff'],yellow:['黄色','#e5bd18'],pink:['粉色','#e65cab'],cyan:['青色','#13b9c7'],white:['白色','#fff'],off:['熄灭','#777'],'white-green':['白色 / 绿色','linear-gradient(90deg,#fff 50%,#34b853 50%)']};
	var effects = {steady:'常亮',breathe:'呼吸',blink:'闪烁',off:''};
	var reasons = {normal:'系统正常',temperature:'CPU 温度超限',disk:'磁盘容量超限',cpu:'CPU 使用率超限',memory:'内存使用率超限',network:'网络异常',night:'夜间自动熄灯',disabled:'已关闭',error:'呼吸灯运行异常'};
	var lastUpdate, observedAt = 0, attached = false;
	function unavailable() {
		dot.style.background = '#777';
		text.textContent = '暂未获取运行状态';
	}
	function refresh() {
		if (row.isConnected) attached = true;
		else if (attached) { poll.remove(refresh); return Promise.resolve(); }
		return fs.read('/var/run/oect-led.status').then(function(raw) {
			var state = JSON.parse(raw);
			if (lastUpdate !== state.updated) {
				lastUpdate = state.updated;
				observedAt = Date.now();
			}
			if (!modes[state.mode] || !colors[state.color] || Date.now() - observedAt > 15000) return unavailable();
			dot.style.background = colors[state.color][1];
			text.textContent = [modes[state.mode], colors[state.color][0] + (effects[state.effect] || ''), reasons[state.reason]].filter(Boolean).join(' · ');
		}).catch(unavailable);
	}
	poll.add(refresh, 3);
	return row;
}

return view.extend({
	render: function() {
		var m = new form.Map('oect-led', 'OECT LED 指示灯', '设置 RGB 指示灯、状态提醒和夜间熄灯。保存并应用后立即生效。');
		var s = m.section(form.NamedSection, 'settings', 'led');
		var o = s.option(form.DummyValue, '_live_status', '当前运行状态');
		o.renderWidget = liveStatus;
		o.parse = function() { return Promise.resolve(); };
		o = s.option(form.ListValue, 'mode', '工作模式');
		o.value('manual', '手动颜色');
		o.value('breathe', '呼吸灯');
		o.value('auto', '系统状态');
		o.value('off', '关闭');
		o = s.option(form.ListValue, 'color', '颜色（应用后预览）');
		[['green','绿色'],['red','红色'],['blue','蓝色'],['yellow','黄色'],['pink','粉色'],['cyan','青色'],['white','白色']].forEach(function(c) { o.value(c[0],c[1]); });
		o.depends('mode', 'manual');
		o.depends('mode', 'breathe');
		o.retain = true;
		o = s.option(form.Flag, 'night', '夜间自动熄灯');
		o.rmempty = false;
		[['night_start','开始时间','23:00'],['night_end','结束时间','07:00']].forEach(function(t) {
			var f = s.option(form.Value, t[0], t[1]);
			f.default = t[2];
			f.depends('night','1');
			f.validate = function(section, value) { return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value) || '请输入 HH:MM 格式'; };
			f.rmempty = false;
			f.retain = true;
		});
		[['cpu_threshold','CPU 使用率 (%)',80],['mem_threshold','内存使用率 (%)',80],['disk_threshold','磁盘使用率 (%)',85],['temperature','CPU 温度 (°C)',75]].forEach(function(t) {
			var f = s.option(form.Value, t[0], t[1]);
			f.datatype = 'range(1,100)';
			f.default = String(t[2]);
			f.depends('mode','auto');
			f.rmempty = false;
			f.retain = true;
			if (t[0] === 'disk_threshold') f.description = '自动检查系统盘及当前已挂载的 SATA/USB 硬盘，任意磁盘容量超限时显示粉色。';
		});
		o = s.option(form.Flag,'network_check','网络异常闪烁');
		o.depends('mode','auto');
		o.retain = true;
		o = s.option(form.Value,'ping_host','网络检测 IPv4 地址');
		o.datatype = 'ip4addr';
		o.default = '223.5.5.5';
		o.depends({mode:'auto',network_check:'1'});
		o.retain = true;
		return m.render();
	}
});

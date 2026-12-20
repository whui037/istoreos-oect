'use strict';
'require view';
'require form';

return view.extend({
	render: function() {
		var m = new form.Map('oect-led', 'OECT LED 指示灯', '设置 RGB 指示灯、状态提醒和夜间熄灯。保存并应用后立即生效。');
		var s = m.section(form.NamedSection, 'settings', 'led');
		var o = s.option(form.ListValue, 'mode', '工作模式');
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
		});
		o = s.option(form.Flag,'disk_alert','硬盘掉线提醒', '自动监控系统盘及已挂载的 SATA/USB 硬盘。任意盘容量超限显示粉色，掉线显示红色闪烁。主动移除临时硬盘后，关闭本项并应用，再开启即可重置自动发现记录。已配置自动挂载的硬盘仍会检查。');
		o.default = '1';
		o.rmempty = false;
		o.depends('mode','auto');
		o.retain = true;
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

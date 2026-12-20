'use strict';
'require view';
'require form';
'require oect-led.status as ledStatus';

return view.extend({
	render: function() {
		var m = new form.Map('oect-led', 'OECT LED 指示灯', '设置 RGB 指示灯、状态提醒和夜间熄灯。保存并应用后立即生效。');
		var s = m.section(form.NamedSection, 'settings', 'led');
		var fieldGroups = [
			[['mode']],
			[['color'], ['manual_effect']],
			[['night'], ['night_start'], ['night_end']],
			[['normal_color', 'normal_effect']],
			[['cpu_threshold', 'cpu_color', 'cpu_effect']],
			[['mem_threshold', 'memory_color', 'memory_effect']],
			[['disk_threshold', 'disk_color', 'disk_effect']],
			[['temperature', 'temperature_color', 'temperature_effect']],
			[['network_check', 'network_color', 'network_effect'], ['ping_host']]
		];
		var renderSettings = s.render.bind(s);
		s.render = function() {
			return renderSettings().then(function(settings) {
				settings.classList.add('oect-led-settings');
				fieldGroups.forEach(function(rows) {
					var fieldsByRow = rows.map(function(names) {
						return names.map(function(name) {
							return settings.querySelector('.cbi-value[data-name="' + name + '"]');
						});
					});
					if (fieldsByRow.some(function(fields) { return fields.some(function(field) { return !field; }); })) return;
					var group = E('div', {class:'oect-led-field-group'});
					fieldsByRow[0][0].before(group);
					fieldsByRow.forEach(function(fields) {
						if (fields.length === 1) {
							group.appendChild(fields[0]);
							return;
						}
						var row = E('div', {class:'oect-led-rule-fields' + (fields.length === 2 ? ' two-controls' : '')});
						group.appendChild(row);
						fields.forEach(function(field) { row.appendChild(field); });
						var description = fields[0].querySelector('.cbi-value-description');
						if (description) row.appendChild(description);
					});
				});
				return E('div', {class:'cbi-section oect-led-grid'}, [
					E('link', {rel:'stylesheet', href:L.resource('oect-led/status.css') + '?v=7'}),
					settings,
					ledStatus.render()
				]);
			});
		};
		var o = s.option(form.ListValue, 'mode', '工作模式');
		o.value('manual', '手动');
		o.value('auto', '系统状态');
		o.value('off', '关闭');
		function addColor(name, title, mode, defaultColor) {
			var color = s.option(form.ListValue, name, title);
			[['green','绿色'],['red','红色'],['blue','蓝色'],['yellow','黄色'],['pink','粉色'],['cyan','青色'],['white','白色']].forEach(function(c) { color.value(c[0],c[1]); });
			color.default = defaultColor;
			color.depends(typeof mode === 'string' ? {mode:mode} : mode);
			color.retain = true;
		}
		function addEffect(name, title, mode, defaultEffect) {
			var effect = s.option(form.ListValue, name, title);
			effect.value('steady', '常亮');
			effect.value('breathe', '呼吸');
			effect.default = defaultEffect || 'steady';
			effect.depends(typeof mode === 'string' ? {mode:mode} : mode);
			effect.retain = true;
		}
		addColor('color', '颜色（应用后预览）', 'manual', 'green');
		addEffect('manual_effect', '灯效', 'manual');
		o = s.option(form.Flag, 'night', '夜间自动熄灯');
		o.rmempty = false;
		o.depends('mode', 'manual');
		o.depends('mode', 'auto');
		o.retain = true;
		[['night_start','开始时间','23:00'],['night_end','结束时间','07:00']].forEach(function(t) {
			var f = s.option(form.Value, t[0], t[1]);
			f.default = t[2];
			f.depends({mode:'manual', night:'1'});
			f.depends({mode:'auto', night:'1'});
			f.validate = function(section, value) { return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value) || '请输入 HH:MM 格式'; };
			f.rmempty = false;
			f.retain = true;
		});
		addColor('normal_color', '系统正常', 'auto', 'cyan');
		addEffect('normal_effect', '系统正常灯效', 'auto');
		[['cpu_threshold','CPU 超限 (%)',80,'cpu','CPU 超限','yellow'],
		 ['mem_threshold','内存超限 (%)',80,'memory','内存超限','yellow'],
		 ['disk_threshold','磁盘超限 (%)',85,'disk','磁盘超限','pink'],
		 ['temperature','温度超限 (°C)',75,'temperature','温度超限','pink']].forEach(function(t) {
			var f = s.option(form.Value, t[0], t[1]);
			f.datatype = 'range(1,100)';
			f.default = String(t[2]);
			f.depends('mode','auto');
			f.rmempty = false;
			f.retain = true;
			if (t[0] === 'disk_threshold') f.description = '自动检查系统盘及当前已挂载的 SATA/USB 硬盘，任意磁盘容量超限时触发灯光提醒。';
			addColor(t[3] + '_color', t[4] + '颜色', 'auto', t[5]);
			addEffect(t[3] + '_effect', t[4] + '灯效', 'auto');
		});
		o = s.option(form.Flag,'network_check','网络异常检测');
		o.depends('mode','auto');
		o.rmempty = false;
		o.retain = true;
		var networkEnabled = {mode:'auto', network_check:'1'};
		addColor('network_color', '网络异常颜色', networkEnabled, 'white');
		addEffect('network_effect', '网络异常灯效', networkEnabled, 'breathe');
		o = s.option(form.Value,'ping_host','网络检测 IPv4 地址');
		o.description = '对该地址进行 Ping 检测，连续 10 次失败才判定网络异常，任意一次成功即清零。';
		o.datatype = 'ip4addr';
		o.default = '223.5.5.5';
		o.depends({mode:'auto',network_check:'1'});
		o.retain = true;
		return m.render();
	}
});

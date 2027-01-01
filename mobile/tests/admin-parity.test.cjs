/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const read = (file) => readFileSync(join(__dirname, '..', 'src', file), 'utf8');

test('admin dashboard keeps the website recent sections linked to their records', () => {
  const screen = read('app/admin/index.tsx');
  for (const section of ['Recent donations', 'Recent deliveries', 'Recent registrations']) assert.ok(screen.includes(section));
  for (const route of ['/admin/record', '/admin/delivery', '/admin/account']) assert.ok(screen.includes(route));
});

test('admin filters open the shared selector, expose selection and apply a chosen value', () => {
  const ts = require('typescript');
  const vm = require('node:vm');
  const state = [];
  let cursor = 0;
  const react = { useState: initial => {
    const index = cursor++;
    if (!(index in state)) state[index] = initial;
    return [state[index], next => { state[index] = next; }];
  } };
  const jsx = (type, props) => ({ type, props });
  const load = file => {
    const module = { exports: {} };
    const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInNewContext(`(function(require,module,exports){${code}\n})`, {})(name => {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name.endsWith('/InlineSelect')) return load('components/foodguard/InlineSelect.tsx');
      if (name.endsWith('/ThemedNative')) return { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView' };
      if (name === 'react-native') return { Modal: 'Modal' };
      if (name.endsWith('/appearance')) return { useFoodguardAppearance: () => ({ dark: false }) };
      if (name.endsWith('/DonorUI')) return { Action: 'Action', s: {} };
      return {};
    }, module, module.exports);
    return module.exports;
  };
  const { AdminSelect } = load('app/admin/users.tsx');
  let value = 'DONOR';
  const render = () => {
    cursor = 0;
    const element = AdminSelect({ label: 'Role', value, options: [['DONOR', 'Donor'], ['VOLUNTEER', 'Volunteer']], onChange: next => { value = next; } });
    return element.type(element.props);
  };
  const all = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(all)];
  let nodes = all(render());
  const trigger = nodes.find(node => node.props?.accessibilityLabel === 'Role');
  assert.equal(trigger.props.accessibilityState.expanded, false);
  trigger.props.onPress(); nodes = all(render());
  assert.equal(nodes.find(node => node.type === 'Modal').props.visible, true);
  const choices = nodes.filter(node => node.props?.accessibilityRole === 'radio');
  assert.equal(choices.length, 2);
  assert.equal(choices[0].props.accessibilityState.checked, true);
  choices[1].props.onPress(); nodes = all(render());
  assert.equal(value, 'VOLUNTEER');
  assert.equal(nodes.find(node => node.type === 'Modal').props.visible, false);
  assert.equal(nodes.filter(node => node.props?.accessibilityRole === 'radio')[1].props.accessibilityState.checked, true);
});

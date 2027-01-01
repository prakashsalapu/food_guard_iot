/* global __dirname */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function fixture() {
  const module = { exports: {} };
  const jsx = (type, props) => ({ type, props });
  const code = ts.transpileModule(readFileSync(join(__dirname, '../src/components/foodguard/ThemedAlert.tsx'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mocks = {
    react: { useState: value => [value, () => {}], useEffect: work => work() },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Modal: 'Modal' },
    '@/lib/appearance': { useFoodguardAppearance: () => ({ dark: true }) },
    '@/constants/native-theme': { darkTheme: {}, lightTheme: {}, fonts: {} },
    './ThemedNative': { Text: 'Text', View: 'View' },
    './Button': { Action: 'Action' },
  };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, {})(name => {
    assert.ok(name in mocks, 'unexpected/cyclic alert dependency: ' + name);
    return mocks[name];
  }, module, module.exports);
  const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
  return { ...module.exports, render: () => nodes(module.exports.ThemedAlertProvider({ children: null })) };
}

test('themed background tracking disclosure requires a choice and invokes it once', () => {
  const f = fixture();
  let choices = 0;
  f.Alert.alert('Background tracking', 'Explicit location consent', [{ text: 'Not now', style: 'cancel' }, { text: 'Continue', onPress: () => { choices++; } }], { cancelable: false });
  const nodes = f.render();
  nodes.find(node => node.type === 'Modal').props.onRequestClose();
  assert.equal(choices, 0);
  const button = nodes.find(node => node.props?.title === 'Continue');
  button.props.onPress(); button.props.onPress();
  assert.equal(choices, 1);
  assert.equal(f.render().some(node => node.type === 'Modal'), false);
});

test('offline notices stay queued and cancel callbacks remain actionable', () => {
  const f = fixture();
  let cancelled = false;
  f.Alert.alert('First', 'Offline', [{ text: 'Cancel', style: 'cancel', onPress: () => { cancelled = true; } }]);
  f.Alert.alert('Second', 'Retry later');
  f.render().find(node => node.type === 'Modal').props.onRequestClose();
  assert.equal(cancelled, true);
  const nodes = f.render();
  assert.ok(nodes.some(node => node.props?.children === 'Second'));
  nodes.find(node => node.props?.title === 'OK').props.onPress();
  assert.equal(f.render().some(node => node.type === 'Modal'), false);
});

// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { OtpInput } from './OtpInput';

it('advances, navigates, deletes and accepts a pasted code in six boxes', () => {
  function Example() {
    const [value, setValue] = useState('');
    return <><OtpInput value={value} onChange={setValue} invalid /><output>{value}</output></>;
  }
  render(<Example />);
  const boxes = screen.getAllByRole('textbox') as HTMLInputElement[];
  expect(boxes).toHaveLength(6);
  expect(document.activeElement).toBe(boxes[0]);
  expect(boxes[0].getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(boxes[0], { target: { value: '1' } });
  expect(document.activeElement).toBe(boxes[1]);
  fireEvent.keyDown(boxes[1], { key: 'Backspace' });
  expect(document.activeElement).toBe(boxes[0]);
  expect(boxes[0].value).toBe('');
  fireEvent.paste(boxes[0], { clipboardData: { getData: () => '123456' } });
  expect(boxes.map(box => box.value)).toEqual(['1', '2', '3', '4', '5', '6']);
  expect(screen.getByText('123456')).toBeTruthy();
  fireEvent.keyDown(boxes[5], { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(boxes[4]);
});

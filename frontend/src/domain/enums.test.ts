import { artifactKindMeta, transformKindLabel } from './enums';

test('known artifact kinds map to label + color', () => {
  expect(artifactKindMeta(0)).toEqual({ key: 'dataset', label: 'Dataset', colorVar: 'kind-dataset' });
  expect(artifactKindMeta(2)).toEqual({ key: 'result', label: 'Result', colorVar: 'kind-result' });
  expect(artifactKindMeta(4)).toEqual({ key: 'model', label: 'Model', colorVar: 'kind-other' });
});

test('unknown artifact kind falls back to other with raw-number label', () => {
  expect(artifactKindMeta(99)).toEqual({ key: 'other', label: 'Kind 99', colorVar: 'kind-other' });
});

test('transform kinds map to labels, unknown shows raw number', () => {
  expect(transformKindLabel(1)).toBe('Backtest');
  expect(transformKindLabel(7)).toBe('Transform 7');
});

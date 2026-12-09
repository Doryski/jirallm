import { describe, expect, it } from 'vitest';
import {
  slimComponent,
  slimField,
  slimIssueType,
  slimLinkType,
  slimProject,
  slimRequiredField,
  slimStatus,
  slimVersion,
} from './slimMeta';

describe('slimMeta', () => {
  it('slims issue types', () => {
    expect(
      slimIssueType({ id: '1', name: 'Bug', subtask: false, description: 'd', iconUrl: 'u' }),
    ).toEqual({ id: '1', name: 'Bug', subtask: false });
  });

  it('slims components', () => {
    expect(slimComponent({ id: '2', name: 'API', description: 'd' })).toEqual({
      id: '2',
      name: 'API',
    });
  });

  it('slims versions', () => {
    expect(
      slimVersion({ id: '3', name: '1.0', released: true, archived: false, releaseDate: 'x' }),
    ).toEqual({ id: '3', name: '1.0', released: true, archived: false });
  });

  it('slims statuses with category key', () => {
    expect(
      slimStatus({
        id: '4',
        name: 'Done',
        description: 'd',
        statusCategory: { id: 3, key: 'done', name: 'Done' },
      }),
    ).toEqual({ id: '4', name: 'Done', category: 'done' });
  });

  it('leaves category undefined without statusCategory', () => {
    expect(slimStatus({ id: '4', name: 'Done' }).category).toBeUndefined();
  });

  it('slims link types', () => {
    expect(slimLinkType({ id: '5', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' })).toEqual({
      id: '5',
      name: 'Blocks',
      inward: 'is blocked by',
      outward: 'blocks',
    });
  });

  it('slims projects', () => {
    expect(slimProject({ id: '6', key: 'ABC', name: 'Abc', style: 'classic' })).toEqual({
      id: '6',
      key: 'ABC',
      name: 'Abc',
    });
  });

  it('slims fields with schema type', () => {
    expect(slimField({ id: 'summary', name: 'Summary', schema: { type: 'string' } })).toEqual({
      id: 'summary',
      name: 'Summary',
      schemaType: 'string',
    });
  });

  it('uses null schema type when missing', () => {
    expect(slimField({ id: 'x', name: 'X' }).schemaType).toBeNull();
  });

  it('slims required fields with allowed values', () => {
    expect(
      slimRequiredField({
        fieldId: 'priority',
        name: 'Priority',
        required: true,
        schemaType: 'priority',
        allowedValues: ['High', 'Low'],
      }),
    ).toEqual({
      fieldId: 'priority',
      name: 'Priority',
      schemaType: 'priority',
      allowedValues: ['High', 'Low'],
    });
  });

  it('omits allowedValues when absent', () => {
    expect(
      slimRequiredField({ fieldId: 'summary', name: 'Summary', required: true, schemaType: 'string' }),
    ).toEqual({ fieldId: 'summary', name: 'Summary', schemaType: 'string' });
  });
});

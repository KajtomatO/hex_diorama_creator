// The small strict XML parser in threemfRead.ts: core code has no DOMParser, and a 3D model that is not XML must
// be reported rather than read as "no colors" (PLAN.md D22).
import { describe, expect, it } from 'vitest';
import { XmlSyntaxError, localName, parseXml } from '../../../src/core/io/threemfRead';
import { entryText, testFile } from '../../fixtures/threemf/helpers';

describe('parseXml: well-formed documents', () => {
  it('builds the element tree with attributes and text', () => {
    const root = parseXml('<?xml version="1.0" encoding="UTF-8"?>\n<!-- c --><a x="1" y=\'2\'><b/>  <c>hi<![CDATA[<&>]]></c></a>\n');
    expect(root.name).toBe('a');
    expect(root.attrs).toEqual({ x: '1', y: '2' });
    expect(root.children.map((c) => c.name)).toEqual(['b', 'c']);
    expect(root.children[1].text).toBe('hi<&>');
  });

  it('decodes entities and character references; literal line breaks in attributes become spaces', () => {
    const root = parseXml('<a v="&lt;&amp;&gt;&quot;&apos;&#65;&#x42;&#10;" w="1\n2">x &amp; y</a>');
    expect(root.attrs.v).toBe('<&>"\'AB\n');
    expect(root.attrs.w).toBe('1 2');
    expect(root.text).toBe('x & y');
  });

  it('keeps prefixes; localName strips them', () => {
    const root = parseXml('<m:model xmlns:m="u"><m:base displaycolor="#FFF"/></m:model>');
    expect(root.name).toBe('m:model');
    expect(localName(root.children[0].name)).toBe('base');
    expect(localName('base')).toBe('base');
  });

  it('skips a BOM, a DOCTYPE with an internal subset, and allows its entities', () => {
    const root = parseXml('﻿<!DOCTYPE a [ <!ENTITY e "x"> ]><a v="&e;"/>');
    expect(root.attrs.v).toBe('&e;');
  });

  it('parses the PrusaSlicer model and model config of files-for-tests/', () => {
    const bytes = testFile('hex_zestaw_kolorow.3mf');
    const model = parseXml(entryText(bytes, '3D/3dmodel.model'));
    expect(localName(model.name)).toBe('model');
    const config = parseXml(entryText(bytes, 'Metadata/Slic3r_PE_model.config'));
    expect(config.name).toBe('config');
  });
});

describe('parseXml: refuses what is not well-formed', () => {
  const bad: [string, RegExp][] = [
    ['', /no root element/],
    ['   ', /no root element/],
    ['<a>', /never closed/],
    ['<a></b>', /closes <a>/],
    ['</a>', /without a start tag/],
    ['<a/><b/>', /second root/],
    ['text<a/>', /outside the root/],
    ['<a x=1/>', /malformed attribute/],
    ['<a x="1"y="2"/>', /malformed attributes/],
    ['<a x="1" x="2"/>', /repeated/],
    ['<a x="<"/>', /malformed attribute/],
    ['<a>&nbsp;</a>', /unknown entity/],
    ['<a>a & b</a>', /bare &/],
    ['<a><!-- x </a>', /unterminated comment/],
    ['<a><![CDATA[ x </a>', /unterminated CDATA/],
    ['<a><? x </a>', /unterminated processing instruction/],
    ['<a>< b/></a>', /starts no tag/],
    ['<a>&#0;</a>', /bad character reference/],
  ];
  for (const [text, why] of bad) {
    it(JSON.stringify(text), () => {
      expect(() => parseXml(text)).toThrow(XmlSyntaxError);
      expect(() => parseXml(text)).toThrow(why);
    });
  }

  it('reports the line', () => {
    expect(() => parseXml('<a>\n<b>\n</c></a>')).toThrow(/line 3/);
  });
});

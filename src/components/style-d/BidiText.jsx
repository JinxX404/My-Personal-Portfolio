import React from 'react';
import { bidiPieces } from 'lib/styleD.mjs';

/** Keep Latin terms in order inside Arabic, and keep و from sticking to them when a line wraps. */
const BidiText = ({ text }) => {
  const value = typeof text === 'string' ? text : '';
  if (!value) return null;
  return bidiPieces(value).map((part, index) => {
    if (part.type === 'pair') {
      return (
        <span className="bidi-pair" dir="rtl" key={index}>
          <span className="bidi-waw">{part.waw}</span>
          {' '}
          <bdi dir="ltr">{part.latin}</bdi>
        </span>
      );
    }
    if (part.type === 'latin') {
      const range = /[-–—]/.test(part.text);
      return <bdi dir="ltr" className={range ? 'bidi-range' : undefined} key={index}>{part.text}</bdi>;
    }
    return <span key={index}>{part.text}</span>;
  });
};

export default BidiText;

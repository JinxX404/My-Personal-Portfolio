import React from 'react';
import { bidiSegments } from 'lib/styleD.mjs';

/** Keep Latin terms such as ASP.NET Core in order inside Arabic sentences. */
const BidiText = ({ text }) => {
  const value = typeof text === 'string' ? text : '';
  if (!value) return null;
  return bidiSegments(value).map((part, index) => (
    part.latin
      ? <bdi key={index} dir="ltr">{part.text}</bdi>
      : <span key={index}>{part.text}</span>
  ));
};

export default BidiText;

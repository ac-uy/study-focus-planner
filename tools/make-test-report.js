// Writes a small one-page PDF report card with invented grades, for trying the report reader by hand.
// Usage: node tools/make-test-report.js <out.pdf>
const fs = require('fs');
const lines = [
  'COLEGIO DE PRUEBA - Boletin de calificaciones',
  'Curso 2026-2027   1a Evaluacion   Fecha: 18/12/2026',
  'Alumno: Nombre Apellido Inventado   DNI 00000000T',
  '',
  'Asignatura              Calificacion   Observaciones',
  'Lengua Castellana       4 (IN)         Debe leer mas en casa',
  'Matematicas             6,5 (BI)       Buen trabajo en clase',
  'Ingles                  NT             ',
  'Geografia e Historia    5 (SU)         Entrega tarde los trabajos',
  'Biologia y Geologia     SB             ',
  '',
  'Observaciones del tutor: trimestre irregular, mejorar la constancia.',
];
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const stream = 'BT /F1 11 Tf 50 780 Td 14 TL\n' + lines.map((l) => '(' + esc(l) + ') Tj T*').join('\n') + '\nET';
const objs = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
];
let pdf = '%PDF-1.4\n';
const offsets = [];
objs.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
const xref = Buffer.byteLength(pdf);
pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
fs.writeFileSync(process.argv[2] || 'test-report.pdf', pdf, 'latin1');
console.log('written', Buffer.byteLength(pdf), 'bytes');

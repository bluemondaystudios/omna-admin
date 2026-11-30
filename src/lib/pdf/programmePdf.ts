// The home exercise programme PDF the patient receives (built on the device, never stored).
import { jsPDF } from 'jspdf';
import { formatDate } from '../dates';
import { doseText } from '../exercises';
import type { HomeProgramme, Patient, PracticeSettings } from '../types';

export interface ProgrammePdfInput {
  programme: Pick<HomeProgramme, 'title' | 'notes' | 'items'>;
  patient: Pick<Patient, 'first_name' | 'last_name'>;
  practice: Pick<PracticeSettings, 'practice_name' | 'phone' | 'email' | 'address'>;
  /** The date printed as "Given" */
  dateIso: string;
  /** JPEG data URLs by image_path */
  images?: Record<string, string>;
  logoDataUrl?: string;
  compress?: boolean;
}

type RGB = [number, number, number];
const INK: RGB = [31, 41, 55];
const BLUE: RGB = [15, 122, 173];
const NAVY: RGB = [28, 43, 58];
const GREY: RGB = [91, 100, 114];
const LINE: RGB = [229, 231, 235];
const TINT: RGB = [231, 244, 251];

const PAGE_W = 210;
const PAGE_H = 297;
const M = 15;
const FOOT = 22;   // space kept for the footer
const IMG = 38;    // picture size, mm

export function buildProgrammePdf({ programme, patient, practice, dateIso, images = {}, logoDataUrl, compress = true }: ProgrammePdfInput): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress });
  doc.setProperties({ title: `Home exercises: ${patient.first_name} ${patient.last_name}`, creator: practice.practice_name });
  const W = PAGE_W - 2 * M;

  // Header band
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, PAGE_W, 30, 'F');
  if (logoDataUrl) {
    doc.setFillColor(255, 255, 255);
    doc.circle(M + 9, 15, 10, 'F');
    doc.addImage(logoDataUrl, 'PNG', M + 1.5, 7.5, 15, 15);
  }
  const hx = logoDataUrl ? M + 24 : M;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(practice.practice_name, hx, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Home exercise programme', hx, 21);

  let y = 42;
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(doc.splitTextToSize(programme.title, W) as string[], M, y);
  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(...GREY);
  doc.text(`For ${patient.first_name} ${patient.last_name}  ·  Given ${formatDate(dateIso)}`, M, y);
  y += 8;

  if (programme.notes) {
    const lines = doc.splitTextToSize(programme.notes, W - 10) as string[];
    const h = lines.length * 5 + 8;
    doc.setFillColor(...TINT);
    doc.roundedRect(M, y, W, h, 2, 2, 'F');
    doc.setTextColor(...INK);
    doc.text(lines, M + 5, y + 6.5);
    y += h + 6;
  }

  const newPage = () => {
    doc.addPage();
    y = M + 4;
  };

  programme.items.forEach((item, idx) => {
    const img = item.image_path ? images[item.image_path] : undefined;
    const textX = img ? M + IMG + 6 : M;
    const textW = W - (textX - M);
    doc.setFontSize(10.5);
    const instr = item.instructions ? (doc.splitTextToSize(item.instructions, textW) as string[]) : [];
    const notes = item.notes ? (doc.splitTextToSize(`Note: ${item.notes}`, textW) as string[]) : [];
    const dose = doseText(item);
    const textH = 7 + (dose ? 6 : 0) + instr.length * 4.8 + (notes.length ? notes.length * 4.8 + 2 : 0);
    const blockH = Math.max(textH, img ? IMG : 0) + 8;
    if (y + blockH > PAGE_H - FOOT) newPage();

    if (idx > 0) {
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.3);
      doc.line(M, y - 3, PAGE_W - M, y - 3);
    }
    if (img) {
      doc.setDrawColor(...LINE);
      doc.roundedRect(M, y, IMG, IMG, 2, 2, 'S');
      doc.addImage(img, 'JPEG', M + 0.5, y + 0.5, IMG - 1, IMG - 1, undefined, 'FAST');
    }
    let ty = y + 5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(...INK);
    doc.text(`${idx + 1}. ${item.name}`, textX, ty);
    ty += 6.5;
    if (dose) {
      doc.setFontSize(10.5);
      doc.setTextColor(...BLUE);
      doc.text(dose, textX, ty);
      ty += 6;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    if (instr.length) {
      doc.text(instr, textX, ty);
      ty += instr.length * 4.8;
    }
    if (notes.length) {
      doc.setFont('helvetica', 'italic');
      doc.setTextColor(...GREY);
      doc.text(notes, textX, ty + 1);
    }
    y += blockH;
  });

  // Footer on every page
  const pages = doc.getNumberOfPages();
  const contact = [practice.phone, practice.email].filter(Boolean).join('  ·  ');
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE);
    doc.line(M, PAGE_H - 17, PAGE_W - M, PAGE_H - 17);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    doc.text('Stop and contact us if an exercise causes sharp or increasing pain, numbness or dizziness.', M, PAGE_H - 12);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...GREY);
    doc.text(`${practice.practice_name}  ·  ${contact}`, M, PAGE_H - 7);
    doc.text(`Page ${p} of ${pages}`, PAGE_W - M, PAGE_H - 7, { align: 'right' });
  }
  return doc;
}

export function programmePdfFile(input: ProgrammePdfInput, fileName: string): File {
  return new File([buildProgrammePdf(input).output('blob')], fileName, { type: 'application/pdf' });
}

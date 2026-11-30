import logoUrl from '../assets/logo.png';

/** The practice logo as a PNG data URL, for PDFs. Missing logo: the PDF is made without it. */
export async function logoDataUrl(): Promise<string | undefined> {
  try {
    const blob = await (await fetch(logoUrl)).blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => resolve(undefined);
      r.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

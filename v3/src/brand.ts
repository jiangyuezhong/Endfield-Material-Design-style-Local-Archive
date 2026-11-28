// One shared EFMD archive mark for the interface, 3D label and opening.
const paths = `<path d="M30 22H205L280 97V163H30V22Z" fill="none" stroke="currentColor" stroke-width="24"/><path d="M82 66H178M82 100H162M82 134H178" fill="none" stroke="currentColor" stroke-width="16"/>`;
export const labelMarkSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 310 185" color="#171713">${paths}</svg>`;
export const logo = `<svg viewBox="0 0 310 205" aria-label="EFMD" role="img">${paths}<text x="155" y="192" text-anchor="middle" font-family="MiSans,sans-serif" font-size="20" font-weight="700" letter-spacing="12">EFMD</text></svg>`;
// The outer contour is the continuous path used by the opening draw.
export const bootMarkContour = "M30 22H205L280 97V163H30Z";

export const brandHeading = `<h1>EFMD</h1><div>LOCAL MEDIA INFORMATION</div><p><span class="brand-analysis" role="img" aria-label="ARCHIVE">ARCHIVE</span> <b>OS</b></p>`;

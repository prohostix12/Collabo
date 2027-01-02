// Collabo's registered office, in the standard Indian postal format (name; floor, door and
// ward; street and locality; landmark; city, district, state and PIN; country). Used by the
// footer, the Contact Us page and the legal pages, so it only needs changing here.

export const COMPANY_NAME = 'COLLABO E COM LLP';

// Short lines, so they fit the footer's narrow column without breaking mid-part.
export const COMPANY_ADDRESS_LINES = [
  'Ground Floor, Door No. 3100',
  'Ward No. 61, M.G. Road',
  'Ravipuram, Near Manikath Road',
  'Kochi, Ernakulam',
  'Kerala 682016, India',
];

// "COLLABO E COM LLP, Ground Floor, Door No. 3100, Ward No. 61, M.G. Road, ..., India"
export const COMPANY_ADDRESS_ONE_LINE = [COMPANY_NAME, ...COMPANY_ADDRESS_LINES].join(', ');

// Shorter form for tight spaces: no name or landmark.
export const COMPANY_ADDRESS_SHORT = 'Ground Floor, Door No. 3100, Ward No. 61, M.G. Road, Ravipuram, Kochi, Kerala 682016, India';

export const COMPANY_MAPS_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
  'COLLABO E COM LLP, M.G. Road, Ravipuram, Kochi, Kerala 682016, India',
)}`;

// The lines of the address with <br /> between them, for JSX.
export const AddressLines = ({ withName = true }) => {
  const lines = withName ? [COMPANY_NAME, ...COMPANY_ADDRESS_LINES] : COMPANY_ADDRESS_LINES;
  return lines.map((line, i) => (
    <span key={line}>{line}{i < lines.length - 1 && <br />}</span>
  ));
};

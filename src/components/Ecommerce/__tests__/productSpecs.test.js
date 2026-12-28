import { customerSpecs } from '../productSpecs';

describe('customerSpecs', () => {
  it('hides the SKU and labels the imported weight as shipping weight', () => {
    const specs = [
      { name: 'SKU', value: '13997_solar_wall_double_lamp_1pc' },
      { name: 'Weight', value: '260g' },
    ];
    expect(customerSpecs(specs)).toEqual([{ name: 'Shipping weight', value: '260 g' }]);
  });

  it('keeps a weight the seller typed in by hand as the product weight', () => {
    const specs = [
      { name: 'Material', value: 'Aluminum' },
      { name: 'Weight', value: '308g' },
      { name: 'Compatibility', value: 'All Laptops & MacBooks' },
    ];
    expect(customerSpecs(specs)).toEqual([
      { name: 'Material', value: 'Aluminum' },
      { name: 'Weight', value: '308 g' },
      { name: 'Compatibility', value: 'All Laptops & MacBooks' },
    ]);
  });

  it('hides barcodes and empty rows, and leaves other values untouched', () => {
    const specs = [
      { name: 'Barcode', value: '8901234567890' },
      { name: 'Dimensions', value: '29 x 15 cm' },
      { name: 'Battery', value: '' },
      { key: 'Power', value: '18W' },
    ];
    expect(customerSpecs(specs)).toEqual([
      { name: 'Dimensions', value: '29 x 15 cm' },
      { name: 'Power', value: '18W' },
    ]);
  });

  it('reads specifications saved as JSON text, an object, or "name: value" lines', () => {
    expect(customerSpecs('[{"name":"SKU","value":"A1"},{"name":"Weight","value":"1.5kg"}]'))
      .toEqual([{ name: 'Shipping weight', value: '1.5 kg' }]);
    expect(customerSpecs('{"Material":"Steel"}')).toEqual([{ name: 'Material', value: 'Steel' }]);
    expect(customerSpecs('Material: Steel\nnot a spec')).toEqual([{ name: 'Material', value: 'Steel' }]);
    expect(customerSpecs(null)).toEqual([]);
    expect(customerSpecs('')).toEqual([]);
  });
});

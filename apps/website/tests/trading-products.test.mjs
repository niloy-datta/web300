import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const cms = JSON.parse(readFileSync(new URL('../content/site-content.json',import.meta.url),'utf8'));
const trading = cms.trading;
const expected = {steel:31,chemicals:55,trucks:20};

test('only steel, chemicals and trucks are primary trading categories',()=>
{
  assert.deepEqual(trading.categories.map(c=>c.id),['steel','chemicals','trucks']);
  assert.equal(cms.sections.trading,true);
  assert.ok(trading.description.includes('steel'));
});

test('three catalogs preserve brochure-backed products and search fields',()=>
{
  for(const [id,count] of Object.entries(expected))
  {
    const portfolio=trading.catalog[id];
    assert.ok(portfolio,'Missing '+id);
    assert.ok(portfolio.groups.length>0);
    const products=portfolio.groups.flatMap(g=>g.products);
    assert.equal(products.length,count,'Wrong '+id+' catalog count');
    assert.ok(products.every(p=>typeof p.name==='string' && p.name.trim()));
    assert.equal(new Set(products.map(p=>p.name)).size,products.length,'Duplicate '+id+' product');
  }
  const chemicals=trading.catalog.chemicals.groups.flatMap(g=>g.products);
  assert.ok(chemicals.every(x=>/^\d{2,7}-\d\d-\d$/.test(x.cas)),'Chemical CAS reference missing or malformed');
  assert.ok(chemicals.some(p=>p.name==='EDTA-Zn'));
  assert.ok(chemicals.some(p=>p.name==='Sodium Hydroxide'));
  assert.ok(trading.catalog.steel.groups.flatMap(g=>g.products).some(p=>p.name==='Steel Plate'));
  assert.ok(trading.catalog.trucks.groups.flatMap(g=>g.products).some(p=>p.name==='Fire Trucks'));
});

test('homepage and admin use the managed trading catalog',()=>
{
  const component=readFileSync(new URL('../components/TradingProducts.tsx',import.meta.url),'utf8');
  const admin=readFileSync(new URL('../app/admin/AdminContent.tsx',import.meta.url),'utf8');
  assert.ok(component.includes('cms.trading.catalog'));
  assert.ok(component.includes('Search products'));
  assert.ok(admin.includes("tab==='trading'"));
  assert.ok(admin.includes('Add product'));
  assert.ok(!component.includes('100% Quality Inspected'));
});

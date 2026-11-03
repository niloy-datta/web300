'use client';

import { useState } from 'react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';

const CONTAINERS = {
  '20GP': { name: '20ft Standard (20GP)', maxCbm: 33.2, maxPayloadKg: 28200, lengthCm: 589, widthCm: 235, heightCm: 239 },
  '40GP': { name: '40ft Standard (40GP)', maxCbm: 67.7, maxPayloadKg: 26600, lengthCm: 1203, widthCm: 235, heightCm: 239 },
  '40HQ': { name: '40ft High Cube (40HQ)', maxCbm: 76.3, maxPayloadKg: 26500, lengthCm: 1203, widthCm: 235, heightCm: 269 },
  '45HQ': { name: '45ft High Cube (45HQ)', maxCbm: 86.0, maxPayloadKg: 25600, lengthCm: 1355, widthCm: 235, heightCm: 269 },
};

export default function ContainerCalculatorPage()
{
  const [boxL, setBoxL] = useState<number>(50);
  const [boxW, setBoxW] = useState<number>(40);
  const [boxH, setBoxH] = useState<number>(30);
  const [boxWeight, setBoxWeight] = useState<number>(15);
  const [boxCount, setBoxCount] = useState<number>(500);


  const boxCbm = (boxL * boxW * boxH) / 1000000;
  const totalCbm = boxCbm * boxCount;
  const totalWeightKg = boxWeight * boxCount;

  return (
    <div style={{ background: '#060b16', minHeight: '100vh', color: '#ffffff' }}>
      <Header />
      <main style={{ maxWidth: '1000px', margin: '0 auto', padding: '140px 20px 80px' }}>
        <div style={{ textAlign: 'center', marginBottom: '40px' }}>
          <p style={{ color: '#d4af37', textTransform: 'uppercase', letterSpacing: '2px', fontWeight: 600, fontSize: '0.9rem' }}>
            Equipment &amp; Space Optimization
          </p>
          <h1 style={{ fontSize: 'clamp(2rem, 3.5vw, 3rem)', fontWeight: 800, marginTop: '8px' }}>
            Container Load Calculator
          </h1>
          <p style={{ color: '#94a3b8', maxWidth: '600px', margin: '10px auto 0' }}>
            Determine container sizing (20GP, 40GP, 40HQ) and prevent costly space waste before booking freight.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '30px' }}>
          {            }
          <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(212, 175, 55, 0.25)', borderRadius: '16px', padding: '30px' }}>
            <h2 style={{ fontSize: '1.2rem', marginBottom: '20px', color: '#ffffff' }}>Carton Dimensions &amp; Quantity</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Length (cm)</label>
                <input type="number" value={boxL} onChange={(e) => setBoxL(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Width (cm)</label>
                <input type="number" value={boxW} onChange={(e) => setBoxW(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Height (cm)</label>
                <input type="number" value={boxH} onChange={(e) => setBoxH(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Single Carton Weight (kg)</label>
                <input type="number" value={boxWeight} onChange={(e) => setBoxWeight(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Total Number of Cartons</label>
                <input type="number" value={boxCount} onChange={(e) => setBoxCount(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
            </div>
          </div>

          {                            }
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ background: 'rgba(212, 175, 55, 0.08)', border: '1px solid #d4af37', borderRadius: '12px', padding: '20px' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', color: '#ffd700' }}>Cargo Batch Summary</h3>
              <p style={{ margin: '8px 0 0', fontSize: '1.4rem', fontWeight: 800 }}>{totalCbm.toFixed(2)} CBM <span style={{ fontSize: '0.9rem', color: '#94a3b8', fontWeight: 400 }}>({totalWeightKg.toLocaleString()} kg)</span></p>
            </div>

            {Object.entries(CONTAINERS).map(([type, spec]) =>
            {
              const utilPercent = Math.min(100, (totalCbm / spec.maxCbm) * 100);
              const maxBoxesFit = Math.floor(spec.maxCbm / boxCbm);
              const isOverWeight = totalWeightKg > spec.maxPayloadKg;

              return (
                <div key={type} style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', padding: '18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h4 style={{ margin: 0, color: '#ffffff', fontSize: '1.05rem' }}>{spec.name}</h4>
                    <span style={{ color: utilPercent > 100 ? '#ef4444' : '#10b981', fontWeight: 700, fontSize: '0.9rem' }}>
                      {utilPercent.toFixed(1)}% full
                    </span>
                  </div>
                  <p style={{ margin: '6px 0 10px', color: '#94a3b8', fontSize: '0.85rem' }}>
                    Capacity: {spec.maxCbm} CBM | Max Payload: {spec.maxPayloadKg.toLocaleString()} kg | Max Boxes: ~{maxBoxesFit}
                  </p>
                  <div style={{ width: '100%', height: '8px', background: 'rgba(255,255,255,0.1)', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ width: `${utilPercent}%`, height: '100%', background: utilPercent > 100 ? '#ef4444' : '#d4af37' }} />
                  </div>
                  {isOverWeight && (
                    <p style={{ color: '#ef4444', fontSize: '0.8rem', margin: '6px 0 0' }}>⚠️ Warning: Exceeds container weight limit!</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

'use client';

import { useState } from 'react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';

export default function VolumetricWeightPage()
{
  const [lengthCm, setLengthCm] = useState<number>(60);
  const [widthCm, setWidthCm] = useState<number>(40);
  const [heightCm, setHeightCm] = useState<number>(40);
  const [actualWeightKg, setActualWeightKg] = useState<number>(18);
  const [pieces, setPieces] = useState<number>(10);


  const singleCbm = (lengthCm * widthCm * heightCm) / 1000000;
  const totalCbm = singleCbm * pieces;
  const totalActualWeight = actualWeightKg * pieces;


  const airVolumetricWeight6000 = ((lengthCm * widthCm * heightCm) / 6000) * pieces;
  const courierVolumetricWeight5000 = ((lengthCm * widthCm * heightCm) / 5000) * pieces;


  const airChargeable = Math.max(totalActualWeight, airVolumetricWeight6000);
  const courierChargeable = Math.max(totalActualWeight, courierVolumetricWeight5000);

  return (
    <div style={{ background: '#060b16', minHeight: '100vh', color: '#ffffff' }}>
      <Header />
      <main style={{ maxWidth: '900px', margin: '0 auto', padding: '140px 20px 80px' }}>
        <div style={{ textAlign: 'center', marginBottom: '40px' }}>
          <p style={{ color: '#d4af37', textTransform: 'uppercase', letterSpacing: '2px', fontWeight: 600, fontSize: '0.9rem' }}>
            Aviation &amp; Maritime Formula Tools
          </p>
          <h1 style={{ fontSize: 'clamp(2rem, 3.5vw, 3rem)', fontWeight: 800, marginTop: '8px' }}>
            CBM &amp; Volumetric Weight Calculator
          </h1>
          <p style={{ color: '#94a3b8', maxWidth: '600px', margin: '10px auto 0' }}>
            International standard chargeable weight formulas for Air Cargo (1:6000), Express Courier (1:5000), and Ocean Freight (1 CBM = 1000 kg).
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '30px' }}>
          {                      }
          <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(212, 175, 55, 0.25)', borderRadius: '16px', padding: '28px' }}>
            <h2 style={{ fontSize: '1.2rem', marginBottom: '20px', color: '#ffffff' }}>Package Parameters</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Length (cm)</label>
                <input type="number" value={lengthCm} onChange={(e) => setLengthCm(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Width (cm)</label>
                <input type="number" value={widthCm} onChange={(e) => setWidthCm(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Height (cm)</label>
                <input type="number" value={heightCm} onChange={(e) => setHeightCm(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Weight per Piece (kg)</label>
                <input type="number" value={actualWeightKg} onChange={(e) => setActualWeightKg(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '4px' }}>Total Number of Pieces</label>
                <input type="number" value={pieces} onChange={(e) => setPieces(Number(e.target.value))} style={{ width: '100%', padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', color: '#ffffff' }} />
              </div>
            </div>
          </div>

          {                        }
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div style={{ background: 'rgba(212, 175, 55, 0.08)', border: '1px solid #d4af37', borderRadius: '12px', padding: '22px' }}>
              <span style={{ fontSize: '0.85rem', color: '#ffd700', textTransform: 'uppercase', letterSpacing: '1px' }}>Ocean Freight CBM</span>
              <p style={{ margin: '6px 0 0', fontSize: '2rem', fontWeight: 800 }}>{totalCbm.toFixed(3)} CBM</p>
              <p style={{ color: '#94a3b8', fontSize: '0.85rem', margin: '4px 0 0' }}>Actual Gross Weight: {totalActualWeight.toLocaleString()} kg</p>
            </div>

            <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '12px', padding: '20px' }}>
              <h3 style={{ margin: 0, color: '#ffffff', fontSize: '1.1rem' }}>Air Cargo (IATA Standard 1:6000)</h3>
              <p style={{ margin: '6px 0', color: '#94a3b8', fontSize: '0.9rem' }}>
                Volumetric Weight: <strong>{airVolumetricWeight6000.toFixed(2)} kg</strong>
              </p>
              <div style={{ background: 'rgba(255,255,255,0.05)', padding: '10px', borderRadius: '6px', marginTop: '8px' }}>
                <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Chargeable Weight:</span>
                <span style={{ fontSize: '1.2rem', fontWeight: 800, color: '#d4af37', marginLeft: '8px' }}>
                  {airChargeable.toFixed(2)} kg
                </span>
                <span style={{ fontSize: '0.8rem', color: '#64748b', display: 'block' }}>
                  ({airChargeable === totalActualWeight ? 'Billed by Actual Weight' : 'Billed by Dimensional Weight'})
                </span>
              </div>
            </div>

            <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '12px', padding: '20px' }}>
              <h3 style={{ margin: 0, color: '#ffffff', fontSize: '1.1rem' }}>Express Courier (DHL/FedEx/UPS 1:5000)</h3>
              <p style={{ margin: '6px 0', color: '#94a3b8', fontSize: '0.9rem' }}>
                Volumetric Weight: <strong>{courierVolumetricWeight5000.toFixed(2)} kg</strong>
              </p>
              <div style={{ background: 'rgba(255,255,255,0.05)', padding: '10px', borderRadius: '6px', marginTop: '8px' }}>
                <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Chargeable Weight:</span>
                <span style={{ fontSize: '1.2rem', fontWeight: 800, color: '#d4af37', marginLeft: '8px' }}>
                  {courierChargeable.toFixed(2)} kg
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

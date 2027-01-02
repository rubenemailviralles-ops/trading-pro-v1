import React from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { tr } from '../i18n';

/** How many wins and losses closed within each length of time. */
export const DurationChart: React.FC<{ data: { name: string; wins: number; losses: number }[] }> = ({ data }) => (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart
        data={data}
        margin={{ top: 10, right: 15, left: -25, bottom: 5 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="#222" vertical={false} />
        <XAxis 
          dataKey="name" 
          stroke="#71717a" 
          fontSize={9} 
          fontFamily="inherit" 
          tickLine={false}
        />
        <YAxis 
          stroke="#71717a" 
          fontSize={9} 
          fontFamily="inherit" 
          tickLine={false}
          allowDecimals={false}
        />
        <Tooltip 
          contentStyle={{ backgroundColor: '#09090b', borderColor: '#272712', borderRadius: '12px', fontSize: '11px', fontFamily: 'inherit', color: '#f4f4f5' }}
          formatter={(value: any, name: any) => {
            const label = name === 'wins' ? 'Wins Closed' : 'Losses Closed';
            return [value, tr(label)];
          }}
          labelFormatter={(label) => tr(`Interval: ${label}`)}
        />
        <Legend 
          verticalAlign="top" 
          height={28} 
          iconType="circle" 
          iconSize={6}
          wrapperStyle={{ fontSize: '9px', fontFamily: 'inherit', paddingBottom: '10px' }}
        />
        <Line 
          type="monotone" 
          dataKey="wins" 
          stroke="#10b981" 
          strokeWidth={2}
          dot={{ r: 1 }}
          activeDot={{ r: 4 }}
        />
        <Line 
          type="monotone" 
          dataKey="losses" 
          stroke="#ef4444" 
          strokeWidth={2}
          dot={{ r: 1 }}
          activeDot={{ r: 4 }}
        />
      </LineChart>
    </ResponsiveContainer>
);

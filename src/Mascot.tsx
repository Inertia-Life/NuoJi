export function Logo() {
  return (
    <svg
      className="logo"
      viewBox="0 0 54 50"
      aria-hidden="true"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g stroke="#194e40" strokeWidth="2.6">
        <path fill="#fffefa" d="M26 10C15 10 6 25 4 34Q2 46 16 46H38Q53 46 49 33C46 22 37 10 26 10Z" />
        <path fill="#65bf7d" d="M26 11Q15 12 15 3Q24 1 26 11M26 11Q27 1 38 2Q38 12 26 11Z" />
        <path fill="#25795d" d="M19 46V39Q19 36 22 36H32Q35 36 35 39V46Z" />
        <path strokeWidth="3.2" d="M16 26v2m21-2v2" />
        <path strokeWidth="2.3" d="M23 28q3.5 5 7 0" />
      </g>
      <path stroke="#ffa996" strokeWidth="3.4" d="M11 32h4m23 0h4" />
    </svg>
  )
}
export function Mascot({ back = false }: { back?: boolean }) {
  return (
    <svg
      className="mascot"
      viewBox="0 0 226 120"
      aria-hidden="true"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        fill="#eaf5ec"
        d="M6 105C7 98 28 94 60 94Q72 89 119 95C174 92 186 96 196 101C221 103 218 109 201 110Q157 113 121 111C57 117 3 111 6 105Z"
      />
      <g stroke="#365c50" strokeWidth="2.4">
        <g transform="rotate(6 169 98)">
          <path d="M146 86h39c5 1 3 4 3 8s1 5-3 6h-39z" fill="#fffbee" />
          <path fill="#efb65c" d="M190 87h-42q-6 0-6 6t6 7h42v3h-44q-8 0-8-9t8-10h44q3 1 0 3Z" />
          <path d="M184 92h-11m9 4h-17" stroke="#dbccae" strokeWidth="1.5" />
        </g>
        <g transform="rotate(-6 169 80)">
          <path fill="#fffdf3" d="M150 72h34q-2 6 0 12h-34z" />
          <path fill="#8cd2ad" d="M147 70h39q3 1 0 3h-35v10h35q3 1 0 3h-39z" />
          <path d="M180 78h-14" stroke="#b9c4b2" strokeWidth="1.5" />
          <path d="M169 78h6v11l-3-3-3 3z" fill="#f49279" strokeWidth="1.6" />
        </g>
        <path
          fill="#fffefa"
          d="M101 24Q76 22 58 50Q43 71 48 89C51 101 73 104 98 102Q151 107 154 85Q157 69 145 50Q128 22 101 24Z"
        />
        <path
          fill="#f2f5e8"
          stroke="none"
          d="M51 74Q56 93 78 92L70 99Q46 98 51 74M148 61Q160 102 131 99V93Q148 86 148 61"
        />
        <path d="M103 24Q82 23 82 9Q100 9 103 24Z" fill="#a9db80" />
        <path d="M103 24Q104 6 126 5Q124 25 103 24Z" fill="#6cc48d" />
        <path d="M104 23l11-10" strokeWidth="1.7" />
        {back ? (
          <path d="M73 61q5-7 10 0m30 0q5-7 10 0" strokeWidth="3" />
        ) : (
          <path stroke="#294a40" strokeWidth="5" d="M77 58v4m41-4v4" />
        )}
        <path stroke="#294a40" d="M93 62q4 6 9 0" strokeWidth="2.8" />
        <path stroke="#ffb2a0" strokeWidth="5.5" d="M65 67h8m49 0h8" />
        <path fill="#fffdf0" d="M69 77V66q17 0 30 10 11-10 30-10v11Z" />
        <path
          fill={back ? '#acc7f5' : '#8ad7b0'}
          d="M98 78Q80 70 63 71l4 29q16 0 31 8 14-8 32-8l4-29q-21 0-36 7Z"
        />
        <path d="M98 79v28" />
        <path stroke="#fffcef" strokeWidth="2.3" d="m107 83 14-4m-14 9 8-2" />
        <path fill="#fffefa" d="M56 89q6 6 12 3 8-6 3-12-3-4-11 0m77 0q-8-4-11 0-5 7 3 12 7 3 12-3" />
        <path
          d="M34 104q-2-17-14-21c-6 13 6 21 14 21Zm0 0q-1-16 8-19 4 12-8 19Z"
          fill="#91d5a0"
          strokeWidth="2"
        />
      </g>
      <path
        fill="#ffcf63"
        stroke="#eab046"
        strokeWidth="1.5"
        d="M46 24q0 10 9 11-9 1-9 11-1-10-9-11 8-1 9-11ZM172 36q1 7 7 8-6 0-7 8-1-8-7-8 6-1 7-8Z"
      />
      <path stroke="#74be93" strokeWidth="3" d="m152 19 5-7m1 14 9-3M28 61l-7-5" />
      <circle cx="197" cy="59" r="2.8" fill="#a9dfbe" />
      <circle cx="67" cy="17" r="2.5" fill="#ffba93" />
    </svg>
  )
}

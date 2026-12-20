import { useId } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

export function FlickFusionLogo({
  size = 44,
  showWordmark = true,
  showTagline = false,
}: {
  size?: number;
  showWordmark?: boolean;
  showTagline?: boolean;
}) {
  const gradId = useId();

  return (
    <View className="flex-row items-center gap-3">
      <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <Defs>
          <LinearGradient id={gradId} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
            <Stop offset="0%" stopColor="#8B5CF6" />
            <Stop offset="55%" stopColor="#A855F7" />
            <Stop offset="100%" stopColor="#EC4899" />
          </LinearGradient>
        </Defs>
        <Rect
          x="4"
          y="4"
          width="56"
          height="56"
          rx="16"
          fill="#131625"
          stroke={`url(#${gradId})`}
          strokeWidth="2.5"
        />
        <Path
          d="M19 46V18H35"
          stroke={`url(#${gradId})`}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M20 31.5L34 31.5L26 25.5V37.5L34 31.5"
          fill={`url(#${gradId})`}
          stroke={`url(#${gradId})`}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <Path
          d="M39 22C44 25.5 46.5 30 46.5 34.5C46.5 39 44 43 39 46"
          stroke="#EC4899"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <Circle cx="39" cy="22" r="3" fill="#8B5CF6" />
        <Circle cx="39" cy="46" r="3" fill="#EC4899" />
      </Svg>

      {showWordmark && (
        <View>
          <Text className="text-xl font-bold text-[#F8FAFC]">
            Flick<Text className="text-[#A855F7]">Fusion</Text>
          </Text>
          {showTagline && (
            <Text className="text-xs text-[#94A3B8]">Watch Together. Stay Connected.</Text>
          )}
        </View>
      )}
    </View>
  );
}

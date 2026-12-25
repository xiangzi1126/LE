import { useNavigate } from 'react-router-dom'
import IconHome from '~icons/heroicons/home-20-solid'

export default function TodayButton() {
  const navigate = useNavigate()

  return (
    <button
      className="flex h-7 w-7 items-center justify-center text-lg text-indigo-500 focus:outline-none"
      type="button"
      title="学习主页"
      aria-label="学习主页"
      onClick={() => navigate('/')}
    >
      <IconHome className="h-5 w-5" />
    </button>
  )
}

import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import IconAcademic from '~icons/heroicons/academic-cap-20-solid'

const QuizButton = () => {
  const navigate = useNavigate()

  const toQuiz = useCallback(() => {
    navigate('/quiz')
  }, [navigate])

  return (
    <button
      type="button"
      onClick={toQuiz}
      className={`flex items-center justify-center rounded p-[2px] text-lg text-indigo-500 outline-none transition-colors duration-300 ease-in-out hover:bg-indigo-400 hover:text-white`}
      title="单词测验"
    >
      <IconAcademic className="icon" />
    </button>
  )
}

export default QuizButton
